/** The norms of the school's own workbook (प्रमाण sheets), in force from 1 June 2025. A school starts with these. */
import { byClassGroup, type ByClassGroup, type ClassGroupKey } from "../attendance.ts";
import { DEFAULT_WEEK_ORDER, PULSES, type Dish, type FoodItem, type MealNorms, type Quantities } from "./norms.ts";

const SPICES: ByClassGroup<Quantities> = {
  "1-5": { jeera: 0.15, mohri: 0.2, halad: 0.2, mirchi: 1.5, oil: 5, salt: 1.5 },
  "6-8": { jeera: 0.2, mohri: 0.3, halad: 0.3, mirchi: 2.2, oil: 7.5, salt: 2 },
};
const RICE: ByClassGroup<number> = { "1-5": 100, "6-8": 150 };
const PULSE: ByClassGroup<number> = { "1-5": 20, "6-8": 30 };

/** The allowance for every item, whether or not a dish uses it. */
export const STANDARD_ALLOWANCE = byClassGroup<Quantities>((group) => ({
  rice: RICE[group],
  ...Object.fromEntries(PULSES.map((pulse) => [pulse, PULSE[group]])),
  ...SPICES[group],
}));

/** Grams of an item on one plate, the same for every dish that uses it. null when older records have dishes that differ. */
export function rationOf(norms: MealNorms, group: ClassGroupKey, item: FoodItem): number | null {
  const amounts = new Set(norms.dishes.flatMap((dish) => dish.gramsPerChild[group][item] ?? []));
  if (amounts.size > 1) return null;
  return [...amounts][0] ?? norms.allowance?.[group][item] ?? STANDARD_ALLOWANCE[group][item]!;
}

const RICE_KHEER = "तांदळाची खीर";
const NACHNI = "नाचणी सत्व";
const sprouted = (pulse: string) => `मोड आलेल${pulse}\n/ स्प्राऊट॒स`;

const dish = (name: string, pulse: FoodItem, kheer = "", sprouts = ""): Dish => ({
  name,
  kheer,
  sprouts,
  gramsPerChild: byClassGroup((group) => ({ rice: RICE[group], [pulse]: PULSE[group], ...SPICES[group] })),
});

export const DEFAULT_NORMS: MealNorms = {
  effectiveFrom: "2025-06-01",
  dishes: [
    dish("व्हेजिटेबल पुलाव", "vatana", RICE_KHEER, sprouted("े वाटाणा")),
    dish("मोड आलेल्या मटकी उसळभात", "matki", NACHNI, sprouted("ी चवळी")),
    dish("चवळीची खिचडी", "chavli"),
    dish("हरभरा पुलाव", "harbhara", RICE_KHEER, sprouted("ी चवळी")),
    dish("मसालेभात", "vatana", RICE_KHEER, sprouted("ा हरभरा")),
    dish("मुगडाळ खिचडी", "moongDal", NACHNI, sprouted("ी चवळी")),
    dish("मसुरी पुलाव", "masoorDal", RICE_KHEER, sprouted("ा हरभरा")),
    dish("मुग शेवगा वरणभात", "moong", RICE_KHEER, sprouted("ा हरभरा")),
    dish("सोयाबीन पुलाव", "soybean"),
    dish("मटार पुलाव", "vatana", NACHNI, sprouted("ी मटकी")),
  ],
  weekPlans: [
    ["व्हेजिटेबल पुलाव", "मोड आलेल्या मटकी उसळभात", "चवळीची खिचडी", "हरभरा पुलाव", "मसालेभात", "मुगडाळ खिचडी"],
    ["मसुरी पुलाव", "मुग शेवगा वरणभात", "सोयाबीन पुलाव", "मोड आलेल्या मटकी उसळभात", "हरभरा पुलाव", "मटार पुलाव"],
  ],
  weekOrder: DEFAULT_WEEK_ORDER,
  costPerPlate: { "1-5": 2.59, "6-8": 3.88 },
  cookHonorarium: 2500,
};
