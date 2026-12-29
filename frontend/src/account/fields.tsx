import { Eye, EyeOff, LockKeyhole } from "lucide-react";
import { useState } from "react";
import { showFeedback } from "../focus";
import { useOnline } from "../online";
import { useLanguage } from "../rider/language";

export function Password({
  name,
  label,
  fresh = false,
}: {
  name: string;
  label: string;
  fresh?: boolean;
}) {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      <div className="account-field">
        <LockKeyhole />
        <input
          id={name}
          name={name}
          type={visible ? "text" : "password"}
          required
          autoCapitalize="none"
          spellCheck={false}
          autoComplete={fresh ? "new-password" : "current-password"}
          minLength={fresh ? 12 : undefined}
          maxLength={fresh ? 128 : 256}
          aria-describedby={fresh ? `${name}-help` : undefined}
          placeholder={
            fresh
              ? t("Choose a password", "पासवर्ड छान्नुहोस्")
              : t("Enter your password", "पासवर्ड लेख्नुहोस्")
          }
        />
        <button
          type="button"
          className="grid size-11 place-items-center rounded-xl hover:text-accent"
          aria-label={
            visible
              ? t("Hide password", "पासवर्ड लुकाउनुहोस्")
              : t("Show password", "पासवर्ड देखाउनुहोस्")
          }
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {fresh && (
        <p className="mt-1.5 text-xs text-muted" id={`${name}-help`}>
          {t("Use 12–128 characters.", "१२–१२८ अक्षर राख्नुहोस्।")}
        </p>
      )}
    </div>
  );
}

const errors: Record<string, string> = {
  "Incorrect username or password.": "प्रयोगकर्ता नाम वा पासवर्ड मिलेन।",
  "Username unavailable.": "यो प्रयोगकर्ता नाम उपलब्ध छैन।",
  "Too many attempts. Try again in a minute.":
    "धेरै पटक प्रयास भयो। एक मिनेटपछि फेरि प्रयास गर्नुहोस्।",
  "Sign in to continue.": "अगाडि बढ्न साइन इन गर्नुहोस्।",
  "The signed-in account changed. Refresh before saving.":
    "खाता फेरिएको छ। सुरक्षित गर्नुअघि पृष्ठ फेरि लोड गर्नुहोस्।",
  "Failed to fetch": "सर्भरसँग सम्पर्क हुन सकेन। फेरि प्रयास गर्नुहोस्।",
};

export function useAction() {
  const { t } = useLanguage();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [success, setSuccess] = useState("");
  function reset() {
    setFailure("");
    setSuccess("");
  }
  async function run(action: () => Promise<void>, message = "") {
    if (busy || !online) return;
    reset();
    setBusy(true);
    try {
      await action();
      setSuccess(message);
    } catch (error) {
      setFailure(
        error instanceof Error
          ? error.message
          : t("Something went wrong. Please try again.", "समस्या आयो। फेरि प्रयास गर्नुहोस्।"),
      );
    } finally {
      setBusy(false);
    }
  }
  const feedback = !online ? (
    <p role="status" className="rounded-xl bg-soft p-3">
      {t("Reconnect to use your account.", "खाता प्रयोग गर्न इन्टरनेट जोड्नुहोस्।")}
    </p>
  ) : failure ? (
    <p ref={showFeedback} role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
      {t(failure, errors[failure] ?? failure)}
    </p>
  ) : success ? (
    <p ref={showFeedback} role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-900">
      {success}
    </p>
  ) : null;
  return { run, busy, online, feedback, reset };
}
