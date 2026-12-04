import { Component, type ReactNode } from 'react';
import { Button, EmptyState } from '@ongem/design-system';
import { t } from '../i18n';
import { reportError } from '../telemetry';

/**
 * UX-A-21: a render error shows a message with Reload and a way to support instead of a blank page, and is reported to
 * telemetry. Around the routed screen the shell stays (`resetKey` is the path, so moving away clears it); at the root
 * it is the last resort on a plain page.
 */
export class ErrorBoundary extends Component<
  {
    children: ReactNode;
    resetKey?: string;
    support?: ReactNode;
    root?: boolean;
  },
  { failed: boolean; key?: string }
> {
  state: { failed: boolean; key?: string } = { failed: false, key: this.props.resetKey };

  static getDerivedStateFromProps(props: { resetKey?: string }, state: { failed: boolean; key?: string }) {
    return props.resetKey !== state.key ? { failed: false, key: props.resetKey } : null;
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    reportError(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const body = (
      <div className="fw-crash" role="alert" data-testid="screen-error">
        <EmptyState
          title={t('app.errors.screen_failed_title')}
          action={
            <span className="fw-crash__actions">
              <Button onClick={() => window.location.reload()} data-testid="screen-error-reload">
                {t('app.errors.screen_failed_reload')}
              </Button>
              {this.props.support}
            </span>
          }
        >
          {t('app.errors.screen_failed_text')}
        </EmptyState>
      </div>
    );
    return this.props.root ? <main className="fw-crash-page">{body}</main> : body;
  }
}
