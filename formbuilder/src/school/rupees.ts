const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const SCALES = [
  [1e7, "Crore"],
  [1e5, "Lakh"],
  [1e3, "Thousand"],
  [100, "Hundred"],
] as const;

const underHundred = (n: number) => (n < 20 ? ONES[n]! : [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(" "));

/** Whole rupees under 100 crore in words, as Form B writes them: "Rupees Five Thousand Only". Empty for zero. */
export function rupeesInWords(amount: number): string {
  const rupees = Math.round(amount);
  if (rupees < 1) return "";
  const words: string[] = [];
  let rest = rupees;
  for (const [size, name] of SCALES) {
    const count = Math.floor(rest / size);
    if (count) words.push(underHundred(count), name);
    rest %= size;
  }
  if (rest) words.push(underHundred(rest));
  return `${rupees === 1 ? "Rupee" : "Rupees"} ${words.join(" ")} Only`;
}
