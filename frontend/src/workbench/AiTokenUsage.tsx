import type { AiUsage } from './backend';

export default function AiTokenUsage({ usage }: { usage: AiUsage | null }) {
  if (!usage) return null;
  return (
    <p className="ai-tooling-reason">
      {usage.source === 'estimate' ? 'Estimated tokens' : 'Provider-reported tokens'} ·{' '}
      {usage.inputTokens.toLocaleString()} input · {usage.outputTokens.toLocaleString()} output
    </p>
  );
}
