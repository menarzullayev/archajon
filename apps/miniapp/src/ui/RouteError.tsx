import { useRouteError } from 'react-router';
import { ErrorState } from './States.tsx';

/** The router's error page, in the app's own design: a failed screen load (or any render error) shows the normal error state with a retry (owner decision 96). */
export function RouteError() {
  const error = useRouteError();
  return <ErrorState error={error} onRetry={() => window.location.reload()} />;
}
