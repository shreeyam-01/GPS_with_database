interface ErrorAlertProps {
  message: string;
}

// Render a consistent error alert banner.
export function ErrorAlert({ message }: ErrorAlertProps): JSX.Element {
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 p-4">
      <h3 className="font-semibold text-red-900">Request failed</h3>
      <p className="mt-1 text-sm text-red-700">{message}</p>
    </div>
  );
}
