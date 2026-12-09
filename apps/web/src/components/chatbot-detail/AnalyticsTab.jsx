import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { getChatbotAnalytics } from "@/lib/api";

function formatRelativeDate(iso) {
  if (!iso) return "—";
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

/**
 * Analytics tab displaying real resolution rate, latency, volume, and low-confidence inquiries.
 */
export function AnalyticsTab({ bot, linkedKb }) {
  const navigate = useNavigate();
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copiedIdx, setCopiedIdx] = useState(null);

  const loadAnalytics = async () => {
    if (!bot?.id) return;
    setLoading(true);
    setError("");
    try {
      const data = await getChatbotAnalytics(bot.id);
      setAnalytics(data);
    } catch (err) {
      setError(err.message || "Failed to load chatbot analytics.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, [bot?.id]);

  const handleAddToKb = async (question, index) => {
    try {
      await navigator.clipboard.writeText(question);
      setCopiedIdx(index);
      setTimeout(() => setCopiedIdx(null), 1500);
    } catch {
      // Ignore clipboard permission errors
    }
    const kbQuery = linkedKb?.id ? `?kbId=${linkedKb.id}` : "";
    navigate(`/knowledge-bases${kbQuery}`);
  };

  if (loading) {
    return (
      <div className="card bot-detail-card-padded" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <Loader2 size={16} className="spin" /> Loading live analytics...
      </div>
    );
  }

  if (error) {
    return (
      <div className="card bot-detail-card-padded">
        <p style={{ color: "#ef4444", marginBottom: "10px" }}>{error}</p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={loadAnalytics}>
          <RefreshCw size={13} /> Retry
        </button>
      </div>
    );
  }

  const totalConversations = analytics?.totalConversations ?? 0;
  const totalMessages = analytics?.totalMessages ?? 0;
  const resolutionRate = analytics?.resolutionRate;
  const avgLatencyMs = analytics?.avgLatencyMs;
  const totalTokens = analytics?.totalTokens ?? 0;
  const inquiries = analytics?.unresolvedInquiries || [];

  return (
    <div>
      <div className="metrics-grid bot-detail-tabs">
        <div className="metric-card">
          <span className="metric-label">Resolution Rate</span>
          <div className="metric-value metric-val-success">
            {resolutionRate !== null && resolutionRate !== undefined ? `${resolutionRate}%` : "—"}
          </div>
          <div className="metric-sub">
            {analytics?.assistantMessages || 0} assistant responses evaluated
          </div>
        </div>
        <div className="metric-card">
          <span className="metric-label">Avg Answer Latency</span>
          <div className="metric-value">
            {avgLatencyMs !== null && avgLatencyMs !== undefined ? `${avgLatencyMs}ms` : "—"}
          </div>
          <div className="metric-sub">Average response completion time</div>
        </div>
        <div className="metric-card">
          <span className="metric-label">Conversations &amp; Volume</span>
          <div className="metric-value">{totalConversations}</div>
          <div className="metric-sub">
            {totalMessages} messages · {totalTokens.toLocaleString()} tokens
          </div>
        </div>
      </div>

      <div className="card bot-detail-card-padded">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
          <div>
            <h4 className="bot-detail-card-title">
              Recent Unanswered / Unresolved Inquiries
            </h4>
            <p className="bot-detail-card-desc-spaced">
              Questions where retrieval confidence fell below 45% or no KB citation was found. Use these to expand your Knowledge Base.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={loadAnalytics}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>

        {inquiries.length === 0 ? (
          <div style={{ padding: "20px 0", color: "var(--text-muted)", fontSize: "13px" }}>
            No unresolved or low-confidence inquiries recorded yet. Ask questions in <strong>Test in Assistant</strong> or the embedded widget to see live analytics here.
          </div>
        ) : (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Question Asked</th>
                  <th>Retrieved Score</th>
                  <th>Date</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {inquiries.map((row, i) => (
                  <tr key={i}>
                    <td className="analytics-q-cell">{row.question || row.q}</td>
                    <td>
                      <Badge variant="warning">{row.scorePercent ?? 0}%</Badge>
                    </td>
                    <td className="analytics-date-cell">{formatRelativeDate(row.createdAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm analytics-add-btn"
                        onClick={() => handleAddToKb(row.question || row.q, i)}
                      >
                        {copiedIdx === i ? "Copied!" : "+ Add to KB"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
