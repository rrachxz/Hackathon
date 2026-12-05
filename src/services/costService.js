export function calculateLandedCost(supplier, quantity, platformFee = 150) {
  const goodsCost = Number((supplier.unit * quantity).toFixed(2));
  const toolingCost = supplier.tooling || 0;
  const freightCost = supplier.freight || 0;
  const dutyCost = supplier.duty || 0;
  const taxCost = supplier.tax || 0;

  const totalLandedCost = Number(
    (goodsCost + toolingCost + freightCost + dutyCost + taxCost + platformFee).toFixed(2)
  );
  const landedCostPerUnit = Number((totalLandedCost / quantity).toFixed(3));

  return {
    goodsCost,
    toolingCost,
    freightCost,
    dutyCost,
    taxCost,
    platformFee,
    totalLandedCost,
    landedCostPerUnit
  };
}

export function compareShortlistCosts(suppliers, quantity, targetPrice) {
  const calculated = suppliers.map(s => ({
    supplier: s,
    ...calculateLandedCost(s, quantity)
  }));

  const lowestUnit = [...calculated].sort((a, b) => a.supplier.unit - b.supplier.unit)[0];
  const lowestLanded = [...calculated].sort((a, b) => a.totalLandedCost - b.totalLandedCost)[0];

  const hasCostFlip = lowestUnit.supplier.id !== lowestLanded.supplier.id;
  const insightMessage = hasCostFlip
    ? `${lowestUnit.supplier.name} advertises the cheapest unit price (RM ${lowestUnit.supplier.unit.toFixed(2)}), but high tooling and freight make ${lowestLanded.supplier.name} cheaper once landed (RM ${lowestLanded.landedCostPerUnit.toFixed(3)} vs RM ${lowestUnit.landedCostPerUnit.toFixed(3)} per unit).`
    : `${lowestLanded.supplier.name} is the most cost-effective option on both unit price and landed cost.`;

  return { calculated, lowestUnit, lowestLanded, hasCostFlip, insightMessage };
}