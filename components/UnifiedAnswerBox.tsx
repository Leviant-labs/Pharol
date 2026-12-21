'use client';

import React, { useState } from 'react';
import { Sparkles, ChevronDown, ChevronUp, ExternalLink, RefreshCw, CornerDownLeft } from 'lucide-react';
import { UnifiedAnswer, SearchResult, AnswerFollowUpTurn } from '@/lib/search-types';
import { OpticalGlassPane, OpticalAperture } from './OpticalGlassPane';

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
              className="mx-0.5 inline-flex items-center justify-center rounded px-1 py-0.2 font-mono text-[11px] font-medium text-neutral-700 bg-neutral-200/70 hover:bg-neutral-300 dark:text-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 transition-colors align-baseline"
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
    <OpticalGlassPane
      as="section"
      iridescent
      aria-label="Unified Answer Synthesis"
      className={`transition-colors ${className}`}
    >
      {/* Header row */}
      <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-3">
        <div className="flex items-center gap-2 min-w-0 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          <Sparkles className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" />
          <span className="shrink-0">Unified Answer</span>
          {answer && (
            <>
              <span className="text-neutral-300 dark:text-neutral-700 shrink-0" aria-hidden="true">·</span>
              <span className="truncate font-normal text-xs text-neutral-500 dark:text-neutral-400">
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
              className="squircle-xs pharol-glass-chip p-1.5 text-neutral-600 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white transition-colors"
              aria-label="Regenerate unified answer"
              title="Regenerate answer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="squircle-xs pharol-glass-chip p-1.5 text-neutral-600 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white transition-colors"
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
            <OpticalAperture density="text" className="p-4 space-y-2.5 animate-pulse">
              <div className="h-3.5 w-11/12 rounded bg-neutral-200 dark:bg-white/10" />
              <div className="h-3.5 w-4/5 rounded bg-neutral-200 dark:bg-white/10" />
              <div className="h-3.5 w-2/3 rounded bg-neutral-200 dark:bg-white/10" />
            </OpticalAperture>
          ) : answer ? (
            <div className="space-y-3.5">
              {/* Recessed Optical Aperture — synthesis peeks straight into Layer 0 behind smoked veil */}
              <OpticalAperture density="text" className="p-4 space-y-3">
                <p className="text-[0.9375rem] leading-[1.62] text-neutral-900 dark:text-[#eef3f8] [text-wrap:pretty]">
                  {renderWithCitations(answer.summary)}
                </p>

                {answer.keyPoints && answer.keyPoints.length > 0 && (
                  <ul className="space-y-2 pt-1 text-sm leading-[1.58] text-neutral-700 dark:text-neutral-300">
                    {answer.keyPoints.map((point, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-2 h-1.5 w-1.5 rounded-full bg-sky-500/70 dark:bg-sky-400/70 shrink-0" />
                        <span>{renderWithCitations(point)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </OpticalAperture>

              {answer.citations && answer.citations.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                  <span className="font-medium text-neutral-400 dark:text-neutral-500">
                    Sources
                  </span>
                  {answer.citations.map((cite) => (
                    <div key={cite.index} className="inline-flex items-center gap-1 max-w-[180px]">
                      <span className="font-mono text-xs text-neutral-400 tabular-nums">
                        [{cite.index}]
                      </span>
                      <button
                        type="button"
                        onClick={() => onPreviewCitation({ url: cite.url, title: cite.title, domain: cite.domain })}
                        className="truncate text-xs font-medium text-neutral-700 hover:text-neutral-950 hover:underline dark:text-neutral-300 dark:hover:text-white"
                        title={`Read preview: ${cite.title}`}
                      >
                        {cite.domain}
                      </button>
                      <a
                        href={cite.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 shrink-0"
                        aria-label={`Open ${cite.domain} in new tab`}
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  ))}
                </div>
              )}

              {followUpTurns.length > 0 && (
                <div className="pt-3 border-t border-neutral-900/10 dark:border-white/[0.08] space-y-3">
                  {followUpTurns.map((turn, idx) => (
                    <div key={idx} className="space-y-1 text-sm">
                      <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                        {turn.question}
                      </div>
                      <p className="leading-[1.58] text-neutral-600 dark:text-neutral-300 [text-wrap:pretty]">
                        {renderWithCitations(turn.answer)}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {followUpLoading && (
                <div className="pt-2 space-y-2 animate-pulse">
                  <div className="h-3.5 w-3/4 rounded bg-neutral-200 dark:bg-white/10" />
                  <div className="h-3.5 w-1/2 rounded bg-neutral-200 dark:bg-white/10" />
                </div>
              )}

              {onAskFollowUp && (
                <form
                  onSubmit={handleFollowUpSubmit}
                  className="pt-3 flex items-center gap-2 border-t border-neutral-900/10 dark:border-white/[0.08]"
                >
                  <input
                    type="text"
                    value={followUpInput}
                    onChange={(e) => setFollowUpInput(e.target.value)}
                    placeholder="Ask a follow-up..."
                    aria-label="Ask a follow-up question"
                    disabled={followUpLoading}
                    className="flex-1 min-w-0 bg-transparent py-1 text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none dark:text-neutral-100 dark:placeholder:text-neutral-500"
                  />
                  <button
                    type="submit"
                    disabled={!followUpInput.trim() || followUpLoading}
                    aria-label="Submit follow-up question"
                    className="inline-flex items-center gap-1 squircle-xs pharol-glass-chip px-3 py-1.5 text-xs font-medium text-neutral-700 disabled:opacity-40 dark:text-neutral-200 shrink-0"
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
    </OpticalGlassPane>
  );
}
