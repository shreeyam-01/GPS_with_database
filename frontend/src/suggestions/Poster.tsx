import type { SuggestionBox } from "@aayo/transit";
import { Printer } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useNetwork } from "../rider/network";
import { remoteSite, suggestionLink } from "./links";
import "./poster.css";

export default function Poster({ box }: { box: SuggestionBox }) {
  const { network, index } = useNetwork();
  const { vehicle, office } = box;
  const remote = remoteSite(network.demo);
  const address = new URL(suggestionLink(vehicle.id, box.id), location.origin);
  return (
    <main
      className="suggestion-sign h-full overflow-y-auto bg-soft p-4 text-center print:h-auto print:overflow-visible print:bg-white print:p-0"
      lang="en"
    >
      <div className="mx-auto mb-4 flex max-w-xl items-center justify-between gap-4 print:hidden">
        <a
          className="inline-flex min-h-11 items-center font-semibold text-accent"
          href={address.href}
        >
          Preview form
        </a>
        {remote && (
          <button type="button" className="primary" onClick={() => window.print()}>
            <Printer /> Print sign
          </button>
        )}
      </div>
      <article className="mx-auto grid max-w-xl justify-items-center gap-4 rounded-3xl border border-line bg-white p-6 [overflow-wrap:anywhere] sm:p-9">
        <div className="flex items-center gap-2 text-3xl font-extrabold tracking-tight">
          <img src="/aayo.svg" width="40" height="40" alt="" />
          Aayo
        </div>
        <h1 className="text-2xl font-bold leading-snug sm:text-3xl">
          <span className="block" lang="ne">
            निजी सुझाव दिनुहोस्
          </span>
          Leave a private suggestion
        </h1>
        <strong className="text-xl">
          {index.lines.get(vehicle.routeId)?.route.code ?? vehicle.routeId} · {vehicle.name}{" "}
          <span className="block text-base font-medium">{vehicle.id}</span>
        </strong>
        {remote ? (
          <QRCodeSVG
            role="img"
            aria-label="Suggestion form address"
            value={address.href}
            marginSize={4}
            size={292}
            level="M"
            className="h-auto max-w-full"
          />
        ) : (
          <p className="rounded-xl bg-amber-50 p-4 text-amber-900">
            Local preview only. Print the QR sign from your public HTTPS site so passengers can open
            it.
          </p>
        )}
        <div className="text-xl font-semibold">
          {office && <strong className="block">{office}</strong>}
          <span lang="ne" className="block">
            {office
              ? "सुझाव यस कम्पनीको कार्यालयमा मात्र जान्छ।"
              : "सुझाव यस सवारीको चालकलाई मात्र जान्छ।"}
          </span>
          {office
            ? "Only this company’s office receives your note."
            : "Only this vehicle’s driver receives your note."}
        </div>
        <p className="text-base text-muted">
          <span lang="ne" className="block">
            फोनको क्यामेराले स्क्यान गर्नुहोस्। खाता चाहिँदैन।
          </span>
          Scan with your phone camera. No account needed.
        </p>
        <p>
          <span lang="ne" className="block">
            आपत्कालीन सेवाका लागि होइन।
          </span>
          Not for emergencies.
        </p>
        <strong>{address.host}</strong>
      </article>
    </main>
  );
}
