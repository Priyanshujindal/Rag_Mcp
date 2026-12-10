"""
app/services/web_search.py
==========================
Model-agnostic live web search service.
Retrieves up-to-date facts from the live web for any query.
Supports:
  1. Optional Tavily API if configured
  2. Google News RSS (reliable real-time news & current events, no API key required)
  3. DuckDuckGo HTML / Lite Search (free general web search)
  4. Wikipedia API Search (free encyclopedic / entity fact lookup)
"""

from __future__ import annotations

import asyncio
import re
import urllib.parse
import xml.etree.ElementTree as ET
from typing import List
import httpx
from bs4 import BeautifulSoup

from app.core.config import get_settings
from app.core.logging import logger


def _clean_ddg_url(raw_url: str) -> str:
    """Decodes DuckDuckGo redirection links to the actual destination URL."""
    if "uddg=" in raw_url:
        parsed = urllib.parse.urlparse(raw_url)
        qs = urllib.parse.parse_qs(parsed.query)
        if "uddg" in qs and qs["uddg"]:
            return qs["uddg"][0]
    if raw_url.startswith("//"):
        return f"https:{raw_url}"
    return raw_url


def _strip_html(text: str) -> str:
    """Strips HTML tags and unescapes entities."""
    clean = re.sub(r"<[^>]+>", "", text or "")
    return re.sub(r"\s+", " ", clean).strip()


_STOP_WORDS = {
    "a", "an", "the", "and", "or", "but", "if", "because", "as", "what",
    "which", "who", "whom", "this", "that", "these", "those", "am", "is",
    "are", "was", "were", "be", "been", "being", "have", "has", "had",
    "having", "do", "does", "did", "doing", "how", "many", "much", "why",
    "when", "where", "tell", "me", "about", "for", "with", "at", "by",
    "from", "to", "in", "on", "of", "off", "over", "under", "again",
    "can", "could", "will", "would", "shall", "should", "may", "might",
}


def calculate_web_score(
    query: str,
    title: str = "",
    snippet: str = "",
    rank: int = 0,
) -> float:
    """
    Computes a realistic relevance score (0.55 - 0.96) for a web search hit
    based on search engine rank position decay and keyword overlap with the query.
    """
    base_rank_score = max(0.58, 0.94 - (rank * 0.05))
    clean_query = (query or "").lower()
    raw_tokens = re.findall(r"\b[a-z0-9_-]{2,}\b", clean_query)
    query_tokens = [tok for tok in raw_tokens if tok not in _STOP_WORDS]

    if not query_tokens:
        return round(base_rank_score, 2)

    title_lower = (title or "").lower()
    snippet_lower = (snippet or "").lower()

    score_sum = 0.0
    for tok in query_tokens:
        if tok in title_lower:
            score_sum += 1.0
        elif tok in snippet_lower:
            score_sum += 0.5

    overlap_ratio = min(1.0, score_sum / len(query_tokens))
    final_score = (base_rank_score * 0.60) + (0.60 + overlap_ratio * 0.36) * 0.40
    return round(max(0.55, min(0.96, final_score)), 2)


class WebSearchService:
    """
    Asynchronous web search service combining live news RSS, DuckDuckGo, and Wikipedia.
    """

    def __init__(self, timeout: float = 6.0):
        self.timeout = timeout
        self.user_agent = (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/124.0.0.0 Safari/537.36"
        )
        self.api_user_agent = "RagMcpApp/1.0 (https://rag-mcp-seven.vercel.app)"

    async def search(self, query: str, max_results: int = 5) -> List[dict]:
        """
        Executes web search for query, returning a list of dicts with title, url, snippet.
        Tolerates network failures gracefully without raising exceptions.
        """
        query_clean = (query or "").strip()
        if not query_clean:
            return []

        settings = get_settings()

        # 1. If Tavily API Key is configured, use it
        tavily_key = getattr(settings, "TAVILY_API_KEY", "") or ""
        if tavily_key.strip():
            try:
                results = await self._search_tavily(query_clean, tavily_key, max_results)
                if results:
                    return results
            except Exception as exc:
                logger.warning(f"Tavily search failed: {exc}, falling back to free search")

        # 2. Run DuckDuckGo, Google News RSS, and Wikipedia concurrently for fresh & factual coverage
        ddg_task = self._safe_call(self._search_ddg(query_clean, max_results))
        news_task = self._safe_call(self._search_google_news_rss(query_clean, max_results))
        wiki_task = self._safe_call(self._search_wikipedia(query_clean, min(3, max_results)))

        ddg_results, news_results, wiki_results = await asyncio.gather(
            ddg_task, news_task, wiki_task
        )

        merged: List[dict] = []
        seen_urls = set()
        for source_list in (ddg_results, news_results, wiki_results):
            for item in source_list:
                url = item.get("url", "")
                if url and url not in seen_urls:
                    seen_urls.add(url)
                    merged.append(item)
                    if len(merged) >= max_results:
                        return merged

        return merged

    async def _safe_call(self, coro) -> List[dict]:
        try:
            return await coro
        except Exception as exc:
            logger.debug(f"Web search provider error: {exc}")
            return []

    async def _search_ddg(self, query: str, max_results: int = 5) -> List[dict]:
        """Scrapes DuckDuckGo HTML / Lite search results."""
        headers = {
            "User-Agent": self.user_agent,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.5",
        }
        data = {"q": query, "b": ""}

        async with httpx.AsyncClient(timeout=self.timeout, follow_redirects=True) as client:
            resp = await client.post("https://html.duckduckgo.com/html/", data=data, headers=headers)
            if resp.status_code == 200:
                soup = BeautifulSoup(resp.text, "html.parser")
                results = []
                for result_div in soup.select(".result"):
                    if len(results) >= max_results:
                        break
                    title_a = result_div.select_one(".result__title a") or result_div.select_one("a.result__a")
                    snippet_td = result_div.select_one(".result__snippet")
                    if not title_a:
                        continue
                    raw_title = title_a.get_text(strip=True)
                    raw_href = title_a.get("href", "")
                    snippet_text = snippet_td.get_text(strip=True) if snippet_td else ""
                    if not raw_title or not raw_href or "duckduckgo.com/feedback.html" in raw_href:
                        continue
                    results.append({
                        "title": raw_title,
                        "url": _clean_ddg_url(raw_href),
                        "snippet": snippet_text,
                    })
                if results:
                    return results

            # Fallback to DuckDuckGo Lite
            lite_resp = await client.post("https://lite.duckduckgo.com/lite/", data={"q": query}, headers=headers)
            if lite_resp.status_code == 200:
                soup = BeautifulSoup(lite_resp.text, "html.parser")
                results = []
                for link in soup.select("a.result-link"):
                    if len(results) >= max_results:
                        break
                    title = link.get_text(strip=True)
                    href = link.get("href", "")
                    if not title or not href:
                        continue
                    snippet_el = link.find_parent("tr")
                    next_tr = snippet_el.find_next_sibling("tr") if snippet_el else None
                    snippet_text = next_tr.get_text(" ", strip=True) if next_tr else ""
                    results.append({
                        "title": title,
                        "url": _clean_ddg_url(href),
                        "snippet": snippet_text,
                    })
                return results

        return []

    async def _search_google_news_rss(self, query: str, max_results: int = 5) -> List[dict]:
        """Fetches recent live news articles from Google News RSS (no API key required)."""
        encoded = urllib.parse.quote(query)
        url = f"https://news.google.com/rss/search?q={encoded}&hl=en-US&gl=US&ceid=US:en"
        headers = {"User-Agent": self.api_user_agent}

        async with httpx.AsyncClient(timeout=self.timeout, follow_redirects=True) as client:
            resp = await client.get(url, headers=headers)
            if resp.status_code != 200:
                return []

            root = ET.fromstring(resp.text)
            results = []
            for item in root.findall(".//item")[:max_results]:
                title = (item.findtext("title") or "").strip()
                link = (item.findtext("link") or "").strip()
                pub_date = (item.findtext("pubDate") or "").strip()
                raw_desc = item.findtext("description") or ""
                clean_desc = _strip_html(raw_desc)
                snippet = f"[{pub_date}] {clean_desc}" if pub_date and clean_desc else (pub_date or clean_desc or title)
                if title and link:
                    results.append({
                        "title": title,
                        "url": link,
                        "snippet": snippet[:400],
                    })
            return results

    async def _search_wikipedia(self, query: str, max_results: int = 3) -> List[dict]:
        """Queries Wikipedia Search API for entity and topic facts."""
        encoded_query = urllib.parse.quote(query)
        url = (
            f"https://en.wikipedia.org/w/api.php?action=query&list=search"
            f"&srsearch={encoded_query}&utf8=&format=json"
        )
        headers = {"User-Agent": self.api_user_agent}

        async with httpx.AsyncClient(timeout=self.timeout) as client:
            resp = await client.get(url, headers=headers)
            if resp.status_code != 200:
                return []

            data = resp.json()
            search_items = data.get("query", {}).get("search", [])
            results = []

            for item in search_items[:max_results]:
                title = item.get("title", "")
                raw_snippet = item.get("snippet", "")
                clean_snippet = _strip_html(raw_snippet)
                article_url = f"https://en.wikipedia.org/wiki/{urllib.parse.quote(title.replace(' ', '_'))}"

                if title and clean_snippet:
                    results.append({
                        "title": f"{title} - Wikipedia",
                        "url": article_url,
                        "snippet": clean_snippet,
                    })

            return results

    async def _search_tavily(self, query: str, api_key: str, max_results: int = 5) -> List[dict]:
        """Queries Tavily AI search API if configured."""
        payload = {
            "api_key": api_key,
            "query": query,
            "search_depth": "basic",
            "max_results": max_results,
        }
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            resp = await client.post("https://api.tavily.com/search", json=payload)
            if resp.status_code != 200:
                return []
            data = resp.json()
            results = []
            for item in data.get("results", []):
                results.append({
                    "title": item.get("title", ""),
                    "url": item.get("url", ""),
                    "snippet": item.get("content", ""),
                })
            return results
