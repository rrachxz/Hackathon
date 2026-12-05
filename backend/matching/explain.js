/**
 * explain.js - deterministic, template-based match explanations. No LLM.
 *
 * Every branch is guarded so the output can never contain "undefined" or "NaN":
 * if a number is missing the sentence says so instead of formatting it.
 */

const fmt = (n) => Number(n).toLocaleString('en-US');
const pct = (n) => `${Math.abs(Math.round(Number(n)))}%`;

function wallLabel(wall) {
  return wall ? String(wall).replace(/ wall$/, '-wall') : '';
}

function specSentence(spec, listing, specResult) {
  const detail = specResult?.detail ?? {};
  const score = Number(specResult?.score ?? 0);
  const size = detail.requestedSize;
  const wall = detail.requestedWall;
  const colours = detail.requestedColours;
  const category = listing?.category ?? 'product';

  const label = [size, wallLabel(wall)].filter(Boolean).join(' ') || category;

  if (score >= 90) {
    let sentence = `Meets your ${label} spec`;
    if (spec?.customisation?.value) {
      const max = listing?.attributes?.print_colours_max;
      if (Number.isFinite(Number(max)) && colours) {
        sentence += ` and prints up to ${max} colours (you asked for ${colours})`;
      } else {
        sentence += ' and offers printing';
      }
    }
    return `${sentence}.`;
  }

  const gaps = Array.isArray(detail.gaps) && detail.gaps.length ? detail.gaps : ['some specification details'];
  return `Only partly matches your ${label} request: it falls short on ${gaps.join(', ')}.`;
}

function performanceSentence(spec, listing, scores) {
  const parts = [];

  const qty = spec?.quantity?.value;
  const moq = Number(listing?.moq);
  if (Number.isFinite(qty) && Number.isFinite(moq)) {
    parts.push(
      moq <= qty
        ? `MOQ of ${fmt(moq)} is inside your ${fmt(qty)}`
        : `MOQ of ${fmt(moq)} is above your ${fmt(qty)}`,
    );
  }

  const lead = scores?.leadTime?.detail ?? {};
  if (Number.isFinite(lead.leadTimeDays)) {
    const days = `${lead.leadTimeDays} day${lead.leadTimeDays === 1 ? '' : 's'}`;
    if (Number.isFinite(lead.bufferDays)) {
      const gap = Math.abs(lead.bufferDays);
      const gapLabel = `${gap} day${gap === 1 ? '' : 's'}`;
      parts.push(
        lead.bufferDays >= 0
          ? `a lead time of ${days} leaves ${gapLabel} of buffer`
          : `a lead time of ${days} misses your deadline by ${gapLabel}`,
      );
    } else {
      parts.push(`lead time is ${days} with no deadline given`);
    }
  }

  const price = scores?.price?.detail ?? {};
  const pctVsTarget = price.priceVsTargetPct;
  if (pctVsTarget === null || pctVsTarget === undefined || !Number.isFinite(Number(pctVsTarget))) {
    parts.push('no target price was given, so price was not scored');
  } else if (Math.abs(pctVsTarget) < 0.5) {
    parts.push('the unit price matches your target');
  } else if (pctVsTarget < 0) {
    parts.push(`the unit price is ${pct(pctVsTarget)} below your target`);
  } else {
    parts.push(`the unit price is ${pct(pctVsTarget)} above your target`);
  }

  if (!parts.length) return '';
  const joined = parts.join(', ').replace(/,([^,]*)$/, ' and$1');
  return `${joined.charAt(0).toUpperCase()}${joined.slice(1)}.`;
}

function riskSentence(risk) {
  const band = risk?.risk_band ?? 'Unknown';
  const signals = Array.isArray(risk?.signals) ? risk.signals : [];

  let chosen = null;
  if (band === 'Low') {
    chosen = [...signals].sort((a, b) => a.effect - b.effect)[0] ?? null;
  } else {
    chosen = [...signals].sort((a, b) => b.effect - a.effect)[0] ?? null;
  }

  const reason = chosen?.reason ? String(chosen.reason).replace(/:\s*risk\s*[+-]\d+\s*$/i, '') : null;
  if (reason) return `${band} risk: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}.`;
  return `${band} risk.`;
}

/**
 * Build the 1-3 sentence explanation for one match.
 * @param {object} spec - parsedSpec
 * @param {object} listing - listing record
 * @param {object} scores - { matchScore, spec, price, moq, leadTime }
 * @param {object} risk - { risk_score, risk_band, signals }
 */
export function explainMatch(spec, listing, scores, risk) {
  const match = Math.round(Number(scores?.matchScore ?? 0));
  const first = specSentence(spec, listing, scores?.spec);
  const second = performanceSentence(spec, listing, scores);
  const third = riskSentence(risk);
  return [`${match}% Match - ${first}`, second, third].filter(Boolean).join(' ');
}

export default explainMatch;
