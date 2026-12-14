export type Language = 'hi' | 'en';

export const FARMER_COPY: Record<
  Language,
  {
    appTitle: string;
    subtitle: string;
    tabHome: string;
    tabNewListing: string;
    tabOrders: string;
    tabEarnings: string;
    tabProfile: string;
    voiceHeading: string;
    voiceSub: string;
    voiceListen: string;
    voiceListening: string;
    voiceSamplePrompt: string;
    cropLabel: string;
    qtyLabel: string;
    priceLabel: string;
    villageLabel: string;
    districtLabel: string;
    gradeLabel: string;
    photoLabel: string;
    uploadPhoto: string;
    aiCheckTitle: string;
    aiDemoBadge: string;
    publishBtn: string;
    incomingOrders: string;
    acceptOrder: string;
    rejectOrder: string;
    noOrders: string;
    myListings: string;
    earningsTitle: string;
    payoutPolicy: string;
    kycLabel: string;
    langToggle: string;
  }
> = {
  hi: {
    appTitle: 'सेतु किसान पोर्टल',
    subtitle: 'सीधे खरीदार को फसल बेचें — पारदर्शी तौल और समय पर भुगतान',
    tabHome: 'मुख्य पृष्ठ',
    tabNewListing: 'नई फसल',
    tabOrders: 'ऑर्डर',
    tabEarnings: 'कमाई',
    tabProfile: 'प्रोफ़ाइल',
    voiceHeading: 'बोलकर फसल जोड़ें (डेमो)',
    voiceSub: 'बोलें या नीचे दिए गए उदाहरण पर टैप करें — जैसे "इंदौर में 500 किलो टमाटर 28 रुपये किलो"',
    voiceListen: 'बोलना शुरू करें',
    voiceListening: 'सुन रहे हैं...',
    voiceSamplePrompt: 'इंदौर सांवेर में 500 किलो देसी टमाटर 28 रुपये प्रति किलो',
    cropLabel: 'फसल चुनें',
    qtyLabel: 'मात्रा (किलो में)',
    priceLabel: 'भाव (₹ प्रति किलो)',
    villageLabel: 'गाँव / मंडी क्षेत्र',
    districtLabel: 'जिला',
    gradeLabel: 'ग्रेड',
    photoLabel: 'फसल की ताज़ा फोटो',
    uploadPhoto: 'फोटो अपलोड करें',
    aiCheckTitle: 'गुणवत्ता जांच (DEMO सिमुलेशन)',
    aiDemoBadge: 'DEMO — प्रारंभिक जांच; अंतिम ग्रेड फील्ड एजेंट तय करेगा',
    publishBtn: 'फसल लिस्ट करें',
    incomingOrders: 'आए हुए ऑर्डर',
    acceptOrder: 'ऑर्डर स्वीकार करें',
    rejectOrder: 'अस्वीकार करें',
    noOrders: 'अभी कोई ऑर्डर नहीं है। आपकी लिस्टिंग सक्रिय होने पर ऑर्डर यहाँ दिखेंगे।',
    myListings: 'मेरी फसल लिस्टिंग',
    earningsTitle: 'कमाई और भुगतान स्थिति',
    payoutPolicy: 'खरीदार की स्वीकृति या निरीक्षण समय समाप्त होने के 24 घंटे के भीतर भुगतान लक्ष्य (विवाद होने पर भुगतान रुका रहेगा)।',
    kycLabel: 'केवाईसी स्थिति',
    langToggle: 'English',
  },
  en: {
    appTitle: 'Settu Farmer Portal',
    subtitle: 'Sell produce directly to verified buyers with transparent weighment and payout tracking',
    tabHome: 'Dashboard',
    tabNewListing: 'New Listing',
    tabOrders: 'Orders',
    tabEarnings: 'Earnings',
    tabProfile: 'Profile',
    voiceHeading: 'Voice Produce Listing (DEMO)',
    voiceSub: 'Speak or tap a quick phrase below — e.g. "500 kg Tomato at Rs 28 in Sanwer Indore"',
    voiceListen: 'Start Voice Input',
    voiceListening: 'Listening...',
    voiceSamplePrompt: '500 kg Tomato at 28 rupees in Sanwer Indore',
    cropLabel: 'Select Crop',
    qtyLabel: 'Quantity (kg)',
    priceLabel: 'Price (INR / kg)',
    villageLabel: 'Village / Block',
    districtLabel: 'District',
    gradeLabel: 'Grade',
    photoLabel: 'Produce Photograph',
    uploadPhoto: 'Upload Photo',
    aiCheckTitle: 'Quality Grading Check (DEMO Simulation)',
    aiDemoBadge: 'DEMO — Heuristic rubric only; Field Agent verifies final grade',
    publishBtn: 'Submit Listing for Review',
    incomingOrders: 'Incoming Orders',
    acceptOrder: 'Confirm Order',
    rejectOrder: 'Reject Order',
    noOrders: 'No orders yet. Once buyers place orders on active listings, they appear here.',
    myListings: 'My Crop Listings',
    earningsTitle: 'Earnings & Payout Tracker',
    payoutPolicy: 'Target payout within 24h of buyer acceptance or inspection window expiry (paused if dispute opens).',
    kycLabel: 'KYC Verification',
    langToggle: 'हिन्दी',
  },
};

export function parseVoiceListingPhrase(phrase: string): {
  cropMatch: string | null;
  quantityKg: number | null;
  pricePerKg: number | null;
  village: string | null;
} {
  const lower = phrase.toLowerCase();
  let cropMatch: string | null = null;
  if (lower.includes('टमाटर') || lower.includes('tomato')) cropMatch = 'crop-tomato';
  else if (lower.includes('प्याज') || lower.includes('onion')) cropMatch = 'crop-onion';
  else if (lower.includes('गेहूं') || lower.includes('गेहूँ') || lower.includes('wheat') || lower.includes('sharbati')) cropMatch = 'crop-wheat';
  else if (lower.includes('मिर्च') || lower.includes('chilli')) cropMatch = 'crop-chilli';
  else if (lower.includes('सोयाबीन') || lower.includes('soybean')) cropMatch = 'crop-soybean';

  const qtyMatch = phrase.match(/(\d+(?:\.\d+)?)\s*(?:किलो|kg|kilogram|क्विंटल|quintal)/i);
  let quantityKg: number | null = qtyMatch ? Number(qtyMatch[1]) : null;
  if (qtyMatch && /क्विंटल|quintal/i.test(qtyMatch[0]) && quantityKg !== null) {
    quantityKg *= 100;
  }

  const priceMatch = phrase.match(/(?:₹|rs\.?|रुपये|rupees|@)\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:रुपये|rupees|rs)/i);
  const priceRaw = priceMatch ? priceMatch[1] || priceMatch[2] : null;
  const pricePerKg = priceRaw ? Number(priceRaw) : null;

  let village: string | null = null;
  if (lower.includes('सांवेर') || lower.includes('sanwer')) village = 'Sanwer';
  else if (lower.includes('देपालपुर') || lower.includes('depalpur')) village = 'Depalpur';
  else if (lower.includes('महू') || lower.includes('mhow')) village = 'Mhow';
  else if (lower.includes('राऊ') || lower.includes('rau')) village = 'Rau';

  return { cropMatch, quantityKg, pricePerKg, village };
}
