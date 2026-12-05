const DIGITS = '০১২৩৪৫৬৭৮৯';
export const toBnDigits = (x) => String(x).replace(/\d/g, (d) => DIGITS[d]);

const COLOURS = { one: 'এক', single: 'এক', two: 'দুই', three: 'তিন', four: 'চার', five: 'পাঁচ', six: 'ছয়' };

const GLOSSARY = [
  // customisation
  [/\b(one|single|two|three|four|five|six)-colou?r logo print\b/gi, (_, n) => `${COLOURS[n.toLowerCase()]} রঙের লোগো প্রিন্ট`],
  [/\blogo print\b/gi, 'লোগো প্রিন্ট'],
  [/\bcustom print(ed)?\b/gi, 'কাস্টম প্রিন্ট'],
  [/\bplain\b|\bno print\b/gi, 'প্রিন্ট ছাড়া'],
  [/\bstandard finish\b/gi, 'স্ট্যান্ডার্ড ফিনিশ'],
  // wall / ply
  [/\bdouble[- ]wall\b/gi, 'ডাবল-ওয়াল'],
  [/\bsingle[- ]wall\b/gi, 'সিঙ্গেল-ওয়াল'],
  [/\bripple[- ]wall\b/gi, 'রিপল-ওয়াল'],
  [/\b(\d+)-ply\b/gi, (_, n) => `${n}-লেয়ার`],
  // products & materials
  [/\bkraft paper coffee cups?\b/gi, 'ক্রাফট পেপার কফি কাপ'],
  [/\bpaper coffee cups?\b/gi, 'পেপার কফি কাপ'],
  [/\bpaper cups?\b/gi, 'পেপার কাপ'],
  [/\borganic cotton tote bags?\b/gi, 'অর্গানিক কটন টোট ব্যাগ'],
  [/\btote bags?\b/gi, 'টোট ব্যাগ'],
  [/\bpaper bags?\b/gi, 'পেপার ব্যাগ'],
  [/\bcorrugated shipping box(?:es)?\b/gi, 'করুগেটেড শিপিং বক্স'],
  [/\bshipping box(?:es)?\b/gi, 'শিপিং বক্স'],
  [/\bplastic containers?\b/gi, 'প্লাস্টিক কন্টেইনার'],
  [/\bt-?shirts?\b/gi, 'টি-শার্ট'],
  [/\bgarments?\b/gi, 'গার্মেন্টস পণ্য'],
  [/\bkraft paper\b/gi, 'ক্রাফট পেপার'],
  [/\bnatural cotton\b/gi, 'প্রাকৃতিক কটন'],
  [/\bcoffee cups?\b/gi, 'কফি কাপ'],
  // units
  [/(\d+(?:\.\d+)?)\s?oz\b/gi, (_, n) => `${n} আউন্স`],
  [/(\d+(?:\.\d+)?)\s?ml\b/gi, (_, n) => `${n} মি.লি.`],
  [/\bcm\b/gi, 'সেমি'],
  [/×|\bx\b/g, '×'],
  // places
  [/\bPort Klang\b/g, 'পোর্ট ক্ল্যাং'],
  [/\bPenang\b/g, 'পেনাং'],
  [/\bChittagong\b|\bChattogram\b/g, 'চট্টগ্রাম'],
  [/\bDhaka\b/g, 'ঢাকা'],
  [/\bMongla\b/g, 'মোংলা'],
  [/\bSingapore\b/g, 'সিঙ্গাপুর'],
  [/\bMalaysia\b/g, 'মালয়েশিয়া'],
  [/\bBangladesh\b/g, 'বাংলাদেশ'],
  [/\bIndonesia\b/g, 'ইন্দোনেশিয়া'],
  [/\bThailand\b/g, 'থাইল্যান্ড'],
];

export function bnPhrase(text) {
  let out = String(text ?? '');
  for (const [re, rep] of GLOSSARY) out = out.replace(re, rep);
  return toBnDigits(out);
}

export function localiseSpec(spec) {
  return {
    product: bnPhrase(spec.product),
    specification: bnPhrase(spec.specification),
    customisation: bnPhrase(spec.customisation),
    destination: bnPhrase(spec.destination),
  };
}