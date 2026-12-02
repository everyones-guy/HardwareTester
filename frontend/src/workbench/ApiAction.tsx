import { type ReactNode, useId, useState } from 'react';
import { FiInfo } from 'react-icons/fi';
import { labApiPath } from './backend';
import './api-action.css';

export default function ApiAction({
  method,
  path,
  description,
  children,
}: {
  method: 'GET' | 'POST';
  path: string;
  description: string;
  children: ReactNode;
}) {
  const id = useId();
  const [pinned, setPinned] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  return (
    <span
      className="api-action"
      data-pinned={pinned}
      data-dismissed={dismissed}
      onPointerEnter={() => setDismissed(false)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setPinned(false);
          setDismissed(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setPinned(false);
          setDismissed(true);
        }
      }}
    >
      {children}
      <button
        className="icon-button api-action-help"
        type="button"
        aria-label="Show API request"
        aria-describedby={id}
        onFocus={() => setDismissed(false)}
        onClick={() => {
          setDismissed(pinned);
          setPinned(!pinned);
        }}
      >
        <FiInfo aria-hidden="true" />
      </button>
      <span className="api-action-tooltip" id={id} role="tooltip">
        <code>
          {method} {labApiPath(path)}
        </code>
        <span>{description}</span>
      </span>
    </span>
  );
}
