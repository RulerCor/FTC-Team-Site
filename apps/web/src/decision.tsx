import { createContext, useContext, useState, type ReactNode } from 'react';
import { Modal } from './shell';

type Question = {
  title: string;
  description: ReactNode;
  action: string;
  reason?: string;
  danger?: boolean;
};
type Decide = (options: Question) => Promise<string | null>;
const Decisions = createContext<Decide>(async () => null);

export function useDecision() {
  return useContext(Decisions);
}

// Use the same keyboard, backdrop, scrolling and focus behavior for decisions in both clients.
export function DecisionLayer({ children }: { children: ReactNode }) {
  const [active, show] = useState<Question & { settle: (result: string | null) => void }>();
  const [reason, edit] = useState('');
  const ask: Decide = (options) =>
    new Promise((resolve) => {
      edit('');
      show({ ...options, settle: resolve });
    });
  function finish(result: string | null) {
    active?.settle(result);
    show(undefined);
  }
  return (
    <Decisions.Provider value={ask}>
      {children}
      {active && (
        <Modal title={active.title} close={() => finish(null)}>
          <div className="decision stack">
            <div>{active.description}</div>
            {active.reason && (
              <label>
                {active.reason}
                <textarea
                  required
                  rows={3}
                  value={reason}
                  onChange={(e) => edit(e.target.value)}
                  maxLength={300}
                />
              </label>
            )}
            <div className="row">
              <button type="button" className="btn outline" onClick={() => finish(null)}>
                取消
              </button>
              <button
                type="button"
                disabled={!!active.reason && !reason.trim()}
                className={active.danger ? 'btn danger' : 'btn ink'}
                onClick={() => finish(active.reason ? reason.trim() : active.action)}
              >
                {active.action}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </Decisions.Provider>
  );
}
