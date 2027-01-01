/** The fields of a school's profile, its facilities and its staff. Forms, parsing and the profile report all read these lists. */

export const PROFILE_FIELDS = ["udise", "address", "village", "cluster", "block", "district", "state", "category", "management", "phone", "email"] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
export type Profile = Record<ProfileField, string>;

export const FACILITIES = {
  classrooms: "count",
  toiletsBoys: "count",
  toiletsGirls: "count",
  computers: "count",
  drinkingWater: "yesNo",
  electricity: "yesNo",
  kitchenShed: "yesNo",
  handwash: "yesNo",
  library: "yesNo",
  laboratory: "yesNo",
  playground: "yesNo",
  ramp: "yesNo",
  compoundWall: "yesNo",
  internet: "yesNo",
  other: "text",
} as const;
export type Facility = keyof typeof FACILITIES;
export const FACILITY_NAMES = Object.keys(FACILITIES) as Facility[];
/** null means nobody has filled it in, which is different from "no" or 0. */
export type Facilities = Record<Facility, number | boolean | string | null>;

export const STAFF_ROLES = ["headmaster", "teacher", "cook", "other"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export interface StaffMember {
  name: string;
  role: StaffRole;
  designation: string;
  responsibilities: string;
  subjects: string;
  phone: string;
}
