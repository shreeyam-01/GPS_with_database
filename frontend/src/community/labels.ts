import { useLanguage } from "../rider/language";

export type Kind = keyof ReturnType<typeof useLabels>["categories"];
export type Field = keyof ReturnType<typeof useLabels>["fields"];

export function useLabels() {
  const { t } = useLanguage();
  return {
    categories: {
      route: t("Missing route", "छुटेको मार्ग"),
      stop: t("Stop or bay", "बिसौनी वा चढ्ने ठाउँ"),
      change: t("Route change", "मार्ग परिवर्तन"),
      frequency: t("Frequency", "सेवा अन्तराल"),
    },
    fields: {
      from: t("From", "कहाँबाट"),
      to: t("To", "कहाँसम्म"),
      via: t("Stops along the way", "बाटोमा पर्ने बिसौनीहरू"),
      route: t("Route name, number or endpoints", "मार्गको नाम, नम्बर वा सुरु र अन्तिम बिसौनी"),
      stop: t("Stop or area name", "बिसौनी वा ठाउँको नाम"),
      location: t("Where to board", "कहाँ चढ्ने"),
      change: t("What changed?", "के परिवर्तन भयो?"),
      intervalMinutes: t("Minutes between vehicles", "दुई सवारीबीचको समय (मिनेट)"),
      period: t("Days or time of day", "दिन वा समय"),
    },
  };
}
