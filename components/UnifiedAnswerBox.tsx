'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, RefreshCw, CornerDownLeft } from 'lucide-react';
import { UnifiedAnswer, SearchResult, AnswerFollowUpTurn } from '@/lib/search-types';

interface UnifiedAnswerBoxProps {
  answer: UnifiedAnswer | null;
  loading: boolean;
  onRegenerate: () => void;
  onCiteClick: (url: string) => void;
  onPreviewCitation: (citation: { url: string; title: string; domain: string }) => void;
  results?: SearchResult[];
  followUpTurns?: AnswerFollowUpTurn[];
  followUpLoading?: boolean;
  onAskFollowUp?: (question: string) => void;
  className?: string;
}

export function UnifiedAnswerBox({
  answer,
  loading,
  onRegenerate,
  onCiteClick,
  onPreviewCitation,
  followUpTurns = [],
  followUpLoading = false,
  onAskFollowUp,
  className = '',
}: UnifiedAnswerBoxProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [followUpInput, setFollowUpInput] = useState('');

  if (!loading && !answer) return null;

  // Render inline [1], [2] markers as interactive citation buttons
  const renderWithCitations = (text: string) => {
    const parts = text.split(/(\[\d+\])/g);
    return parts.map((part, idx) => {
      const match = part.match(/^\[(\d+)\]$/);
      if (match) {
        const citeNum = Number(match[1]);
        const cited = answer?.citations.find((c) => c.index === citeNum);
        if (cited) {
          return (
            <button
              key={idx}
              type="button"
              onClick={() => onCiteClick(cited.url)}
              title={`${cited.title} (${cited.domain})`}
              className="mx-0.5 inline align-baseline font-mono text-[11px] font-medium text-[var(--accent-primary)] hover:text-white transition-colors"
            >
              {citeNum}
            </button>
          );
        }
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  const handleFollowUpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = followUpInput.trim();
    if (!q || followUpLoading || !onAskFollowUp) return;
    setFollowUpInput('');
    onAskFollowUp(q);
  };

  return (
    <section
      aria-label="Unified Answer Synthesis"
      className={`silk-card silk-card-sm ${className}`}
    >
      {/* Header row */}
      <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-3">
        <div className="flex items-center gap-2 min-w-0 text-sm font-semibold text-[var(--ink)]">
          <span className="silk-index shrink-0">01 / Answer</span>
          {answer && (
            <>
              <span className="truncate font-normal text-xs text-[var(--ink-dim)] ml-2">
                {answer.provider === 'gemini-grounded'
                  ? `${answer.citations.length || 1} sources`
                  : 'Instant'}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!loading && answer && (
            <button
              type="button"
              onClick={onRegenerate}
              className="silk-ctl silk-ctl-icon text-[var(--ink)]"
              aria-label="Regenerate unified answer"
              title="Regenerate answer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="silk-ctl silk-ctl-icon text-[var(--ink)]"
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand unified answer' : 'Collapse unified answer'}
          >
            {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="px-5 pb-5 text-left space-y-3.5">
          {loading ? (
            <div className="silk-well p-4 space-y-2.5 animate-pulse">
              <div className="h-3.5 w-11/12 rounded-full bg-white/10" />
              <div className="h-3.5 w-4/5 rounded-full bg-white/10" />
              <div className="h-3.5 w-2/3 rounded-full bg-white/10" />
            </div>
          ) : answer ? (
            <div className="space-y-3.5">
              <div className="silk-well p-4 space-y-3">
                <p className="text-[0.9375rem] leading-[1.62] text-[var(--ink)] [text-wrap:pretty]">
                  {renderWithCitations(answer.summary)}
                </p>

                {answer.keyPoints && answer.keyPoints.length > 0 && (
                  <ul className="space-y-2 pt-1 text-sm leading-[1.58] text-[var(--ink-dim)]">
                    {answer.keyPoints.map((point, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="silk-index shrink-0 pt-0.5" aria-hidden="true">{String(idx + 1).padStart(2, '0')}</span>
                        <span>{renderWithCitations(point)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {answer.citations && answer.citations.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                  <span className="silk-index">
                    Sources
                  </span>
                  {answer.citations.map((cite) => (
                    <div key={cite.index} className="inline-flex items-center gap-1 max-w-[180px]">
                      <span className="silk-url text-[var(--ink-faint)]">
                        [{cite.index}]
                      </span>
                      <button
                        type="button"
                        onClick={() => onPreviewCitation({ url: cite.url, title: cite.title, domain: cite.domain })}
                        className="truncate silk-url text-[var(--accent-primary)] hover:underline"
                        title={`Read preview: ${cite.title}`}
                      >
                        {cite.domain}
                      </button>
                      <a
                        href={cite.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[var(--ink-faint)] hover:text-white shrink-0"
                        aria-label={`Open ${cite.domain} in new tab`}
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  ))}
                </div>
              )}

              {followUpTurns.length > 0 && (
                <div className="pt-3 silk-hairline space-y-3">
                  {followUpTurns.map((turn, idx) => (
                    <div key={idx} className="space-y-1 text-sm">
                      <div className="font-semibold text-[var(--ink)]">
                        {turn.question}
                      </div>
                      <p className="leading-[1.58] text-[var(--ink-dim)] [text-wrap:pretty]">
                        {renderWithCitations(turn.answer)}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {followUpLoading && (
                <div className="pt-2 space-y-2 animate-pulse">
                  <div className="h-3.5 w-3/4 rounded-full bg-white/10" />
                  <div className="h-3.5 w-1/2 rounded-full bg-white/10" />
                </div>
              )}

              {onAskFollowUp && (
                <form
                  onSubmit={handleFollowUpSubmit}
                  className="pt-3 flex items-center gap-2 silk-hairline"
                >
                  <input
                    type="text"
                    value={followUpInput}
                    onChange={(e) => setFollowUpInput(e.target.value)}
                    placeholder="Ask a follow-up..."
                    aria-label="Ask a follow-up question"
                    disabled={followUpLoading}
                    className="silk-input flex-1 min-w-0 px-4 py-2 text-sm text-[var(--ink)]"
                  />
                  <button
                    type="submit"
                    disabled={!followUpInput.trim() || followUpLoading}
                    aria-label="Submit follow-up question"
                    className="silk-ctl silk-ctl-sm silk-tint-sapphire inline-flex items-center gap-1 text-[var(--ink)] disabled:opacity-40 shrink-0"
                  >
                    <span>Ask</span>
                    <CornerDownLeft className="h-3 w-3" />
                  </button>
                </form>
              )}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
