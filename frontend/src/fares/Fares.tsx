import { ArrowUp, BusFront, IdCard, Moon, ReceiptText } from "lucide-react";
import { Page } from "../account/Page";
import { focusHeading } from "../focus";
import { useOnline } from "../online";
import { useRiderBack } from "../rider/GuideLink";
import { useLanguage } from "../rider/language";
import "./fares.css";

// Bagmati Gazette, 2082/12/27, items 1 and 6. See docs/fares.md for the electric tariff.
const bands = [
  ["Up to 5 km", "५ किमिसम्म", 24, 20],
  ["Over 5 to 10 km", "५ भन्दा बढी, १० किमिसम्म", 33, 25],
  ["Over 10 to 15 km", "१० भन्दा बढी, १५ किमिसम्म", 39, 30],
  ["Over 15 to 20 km", "१५ भन्दा बढी, २० किमिसम्म", 44, 33],
  ["Over 20 km", "२० किमिभन्दा बढी", 50, 38],
] as const;

const nepaliNumber = new Intl.NumberFormat(["ne-NP", "en"], { numberingSystem: "deva" });

function ValleyFares() {
  const { t, ne } = useLanguage();
  const price = (fare: number) => (ne ? `रु ${nepaliNumber.format(fare)}` : `Rs ${fare}`);
  return (
    <section>
      <h2 id="prices" tabIndex={-1}>
        <BusFront aria-hidden="true" />
        {t("Kathmandu Valley buses", "काठमाडौं उपत्यकाका बस")}
      </h2>
      <table>
        <caption>
          {t(
            "Full fares from 2082/12/28 BS. Electric buses keep the 2079/01/01 rates.",
            "२०८२/१२/२८ देखि लागू पूरा भाडा। विद्युतीय बसमा २०७९/०१/०१ कै दर कायम छ।",
          )}
        </caption>
        <thead>
          <tr>
            <th scope="col">{t("Route distance", "मार्गको दूरी")}</th>
            <th scope="col">{t("Diesel", "डिजेल")}</th>
            <th scope="col">{t("Electric", "विद्युतीय")}</th>
          </tr>
        </thead>
        <tbody>
          {bands.map(([en, np, diesel, electric]) => (
            <tr key={en}>
              <th scope="row">{t(en, np)}</th>
              <td>{price(diesel)}</td>
              <td>{price(electric)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {t(
          "Ask which band covers your stops. For an 8 km bus ride, the table gives Rs 33 on diesel or Rs 25 on electric.",
          "आफू चढ्ने र ओर्लने बिसौनीबीच कति दूरी पर्छ भनेर सोध्नुहोस्। ८ किमिको भाडा डिजेल बसमा रु ३३ र विद्युतीय बसमा रु २५ पर्छ।",
        )}
      </p>
      <p>
        {t(
          "Outside the Valley, check the route list. For example, Bagmati lists Kathmandu–Dhulikhel at Rs 108 for a non-electric bus.",
          "उपत्यका बाहिरका लागि रुटअनुसारको सूची हेर्नुहोस्। उदाहरणका लागि, बागमतीको सूचीमा काठमाडौं–धुलिखेलको भाडा विद्युतीयबाहेकका बसमा रु १०८ छ।",
        )}
      </p>
      <div className="fare-links">
        <a href="https://moial.bagamati.gov.np/content/557/notification-2082-regarding-adjustment-of-fares-for/">
          {t("Bagmati fare notice", "बागमतीको भाडादर सूचना")}
        </a>
        <a href="https://moial.bagamati.gov.np/content/321/notice-regarding-adjustment-of-fares-of-public/">
          {t("Electric fare table", "विद्युतीय बसको भाडादर")}
        </a>
      </div>
    </section>
  );
}

function Concessions() {
  const { t } = useLanguage();
  return (
    <section>
      <h2 id="discounts" tabIndex={-1}>
        <IdCard aria-hidden="true" />
        {t("Discounts and ID", "भाडा छुट र परिचयपत्र")}
      </h2>
      <h3>{t("Students", "विद्यार्थी")}</h3>
      <p>
        {t(
          "Show a current student ID and ask before paying. We couldn’t verify a Valley-wide rate.",
          "म्याद भएको विद्यार्थी परिचयपत्र देखाएर भाडा तिर्नुअघि छुट सोध्नुहोस्। उपत्यकाभर लागू हुने दर पुष्टि भएन।",
        )}
      </p>
      <div className="fare-links">
        <a href="https://sajhayatayat.com.np/short-routes/">
          {t("Sajha local routes", "साझाका स्थानीय रुट")}
        </a>
        <a href="tel:+97715452686">{t("Ask Sajha: 01-5452686", "साझामा सोध्नुहोस्: ०१-५४५२६८६")}</a>
      </div>
      <h3>{t("Senior citizens", "ज्येष्ठ नागरिक")}</h3>
      <p>
        {t(
          "Nepali citizens aged 60 or over get at least 50% off on public vehicles designated by government notice. Carry your senior citizen ID and check that the bus is covered.",
          "सरकारले सूचनाबाट तोकेका सार्वजनिक सवारीमा ६० वर्ष पूरा भएका नेपाली नागरिकलाई कम्तीमा ५०% छुट छ। ज्येष्ठ नागरिक परिचयपत्र साथमा राख्नुहोस् र बसमा यो नियम लागू हुन्छ कि सोध्नुहोस्।",
        )}
      </p>
      <a href="https://lawcommission.gov.np/content/12918/12918-senior-citizen-act-2006/">
        {t("Senior Citizens Act, sections 2 and 9", "ज्येष्ठ नागरिक ऐन, दफा २ र ९")}
      </a>
      <h3>{t("Passengers with disabilities", "अपाङ्गता भएका यात्रु")}</h3>
      <p>
        {t(
          "Show a red, blue or yellow disability ID for 50% off. The rule covers profound, severe and moderate disability.",
          "पूर्ण अशक्त, अति अशक्त वा मध्यम अपाङ्गता भएका यात्रुले रातो, निलो वा पहेँलो अपाङ्गता परिचयपत्र देखाउँदा ५०% छुट पाउँछन्।",
        )}
      </p>
      <a href="https://lawcommission.gov.np/content/12435/12435-regulations-on-the-rights-of-p/">
        {t("Disability rights rules 5 and 12", "अपाङ्गता अधिकार नियमावली, नियम ५ र १२")}
      </a>
    </section>
  );
}

// Keep the trip as the previous history entry, including in the hash-based preview.
function jumpTo(id: string) {
  const heading = document.getElementById(id);
  heading?.focus({ preventScroll: true });
  heading?.scrollIntoView({ block: "start" });
}

export default function Fares() {
  const { t } = useLanguage();
  const back = useRiderBack();
  const online = useOnline();
  return (
    <Page back={back}>
      <article className="account-card fare-guide">
        <div>
          <h1 id="fare-title" tabIndex={-1} ref={focusHeading}>
            {t("Fares and discounts", "भाडादर र छुट")}
          </h1>
          <p>
            {t(
              "Aayo’s trip prices are pilot examples. Check the latest fare chart on your bus before paying.",
              "आयोको यात्रा योजनामा देखिने भाडा नमुनाका लागि मात्र हो। तिर्नुअघि बसमा हालको भाडा सूची हेर्नुहोस्।",
            )}
          </p>
          {!online && (
            <p role="status">
              {t(
                "Offline · Connect to open the official notices.",
                "अफलाइन · आधिकारिक सूचना खोल्न इन्टरनेट जोड्नुहोस्।",
              )}
            </p>
          )}
          <nav className="fare-index" aria-label={t("Jump to a section", "खण्ड छान्नुहोस्")}>
            <button type="button" onClick={() => jumpTo("prices")}>
              {t("Fares", "भाडा")}
            </button>
            <button type="button" onClick={() => jumpTo("discounts")}>
              {t("Discounts", "छुट")}
            </button>
            <button type="button" onClick={() => jumpTo("night")}>
              {t("Night buses", "रात्रि बस")}
            </button>
            <button type="button" onClick={() => jumpTo("rights")}>
              {t("Passenger rights", "यात्रु अधिकार")}
            </button>
          </nav>
        </div>
        <div className="fare-columns">
          <ValleyFares />
          <Concessions />
        </div>
        <section>
          <h2 id="night" tabIndex={-1}>
            <Moon aria-hidden="true" />
            {t("Night buses", "रात्रि बस")}
          </h2>
          <p>
            {t(
              "Sajha Yatayat and local municipalities announced two night routes: Lagankhel–Budhanilkantha and Thankot–Tribhuvan Airport. Change at New Road. The April 2026 notice lists about every 20 minutes from 8 to 11 pm. Check tonight’s buses in Sajha Plus or call before leaving.",
              "साझा यातायात र स्थानीय तहले लगनखेल–बूढानीलकण्ठ र थानकोट–त्रिभुवन विमानस्थल गरी दुई रात्रि रुट घोषणा गरेका छन्। न्युरोडमा बस फेर्न सकिन्छ। अप्रिल २०२६ को सूचनाअनुसार राति ८ देखि ११ बजेसम्म करिब २० मिनेटमा बस चल्छन्। आजको सेवा साझा प्लसमा हेर्नुहोस् वा निस्कनुअघि फोन गर्नुहोस्।",
            )}
          </p>
          <div className="fare-links">
            <a href="https://sajhayatayat.com.np/sajha-yatayat-night-buses-safer-smarter-late-night-travel/">
              {t("Sajha night service notice", "साझाको रात्रि सेवा सूचना")}
            </a>
            <a href="tel:+97715452686">
              {t("Check service: 01-5452686", "सेवा बुझ्नुहोस्: ०१-५४५२६८६")}
            </a>
          </div>
        </section>
        <section>
          <h2 id="rights" tabIndex={-1}>
            <ReceiptText aria-hidden="true" />
            {t("Passenger rights", "यात्रु अधिकार")}
          </h2>
          <p>
            {t(
              "Large local buses in Bagmati must reserve four seats for women and four for passengers with disabilities. Ask the conductor for help.",
              "बागमतीका स्थानीय रुटमा चल्ने ठूला बसले महिलाका लागि चार र अपाङ्गता भएका यात्रुका लागि चार सिट सुरक्षित राख्नुपर्छ। सहयोगका लागि परिचालकलाई भन्नुहोस्।",
            )}
          </p>
          <p>
            {t(
              "Operators must issue a ticket and may not charge above the set fare. If overcharged, keep the ticket and note the plate number, stops, time and amount.",
              "सञ्चालकले टिकट दिनुपर्छ र तोकिएको दरभन्दा बढी भाडा लिन पाउँदैनन्। बढी भाडा लिएमा टिकट राख्नुहोस् र गाडी नम्बर, बिसौनी, समय र रकम टिप्नुहोस्।",
            )}
          </p>
          <div className="fare-links">
            <a href="https://molet.bagamati.gov.np/content/2/province-vehicles-and-transportation-arrangements-acts--2075/">
              {t("Bagmati Transport Act", "बागमतीको सवारी तथा यातायात ऐन")}
            </a>
            <a href="https://traffic.nepalpolice.gov.np/ujuri-gunaso-form/">
              {t("Valley Traffic Police complaint form", "उपत्यका ट्राफिक प्रहरीको उजुरी फारम")}
            </a>
            <a href="tel:103">{t("Traffic control: 103", "ट्राफिक कन्ट्रोल: १०३")}</a>
          </div>
        </section>
        <small>
          {t("Sources checked 22 December 2026", "स्रोत जाँचिएको मिति: २२ डिसेम्बर २०२६")}
        </small>
        <button type="button" className="fare-top" onClick={() => jumpTo("fare-title")}>
          <ArrowUp /> {t("Back to top", "माथि जानुहोस्")}
        </button>
      </article>
    </Page>
  );
}
