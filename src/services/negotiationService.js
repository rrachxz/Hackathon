import { toBnDigits } from './bengali.js';

const pluralise = (phrase, n) => {
  if (n === 1) return phrase;
  return phrase.replace(/(\w+)$/, (w) => (/(s|x|ch|sh)$/i.test(w) ? w + 'es' : /s$/i.test(w) ? w : w + 's'));
};

export function generateNegotiationBundle(spec, supplier, targetPrice) {
  const target = targetPrice || (supplier.unit * 0.95).toFixed(2);
  const qty = Number(spec.quantity).toLocaleString('en-US');
  const lead = spec.leadTime || 42;
  const product = pluralise(spec.product.toLowerCase(), Number(spec.quantity));
  const bn = spec.bn || {};
  const bnProduct = bn.product || spec.product;
  const bnSpec = bn.specification || spec.specification;
  const bnCustom = bn.customisation || spec.customisation;
  const bnDest = bn.destination || spec.destination;
  const bnNum = (x) => toBnDigits(x);

  const englishDraft = 
`Hello,

We are interested in placing an order for ${qty} ${product} (${spec.specification}) with ${spec.customisation.toLowerCase()}, delivered to ${spec.destination}.

Your quoted price is RM ${supplier.unit.toFixed(2)} per unit. Could you offer RM ${Number(target).toFixed(2)} per unit for this quantity?

We would also like to arrange a pre-production sample and confirm a production and shipping timeline within ${lead} days. Please share your sample cost, payment milestones, and best offer.

Thank you. We look forward to working together.`;

  const bengaliDraft = 
`হ্যালো,

আমরা ${bnDest}-এ ডেলিভারির জন্য ${bnNum(qty)}টি ${bnProduct} (${bnSpec}), ${bnCustom} সহ, অর্ডার করতে আগ্রহী।

আপনাদের প্রস্তাবিত দাম প্রতি ইউনিটে RM ${bnNum(supplier.unit.toFixed(2))}। এই পরিমাণের জন্য কি প্রতি ইউনিটে RM ${bnNum(Number(target).toFixed(2))} দাম নির্ধারণ করা সম্ভব?

আমরা উৎপাদনের পূর্বে একটি নমুনা (স্যাম্পল) মূল্যায়ন করতে চাই এবং ${bnNum(lead)} দিনের মধ্যে উৎপাদন ও শিপিংয়ের সময়সূচি নিশ্চিত করতে আগ্রহী। অনুগ্রহ করে নমুনার খরচ, পেমেন্টের ধাপ এবং আপনাদের সেরা প্রস্তাব জানান।

ধন্যবাদ। একসঙ্গে কাজ করার অপেক্ষায় রইলাম।`;

  return { englishDraft, bengaliDraft };
}