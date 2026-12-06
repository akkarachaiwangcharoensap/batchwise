import { STATSCAN_LIST_KEY } from "../statscan-selection";
import { CUSTOM_REFERENCES_KEY } from "../custom-references";
import { FLYER_SELECTION_PREFIX, FLYER_POSTAL_KEY } from "../flyer-selection";

export const FILTERS_KEY = "flyer:filters:v1";
export const PROVINCE_KEY = "flyer:reference-province:v1";
export const PLAN_KEY = "flyer:shopping-plan:v1";
export const CHOICE_PREFIX = "flyer:benchmark-choice:v1:";
export const SHARED_ITEM_PROFILE = "shared-flyer-items-v1";
export const USER_DATA_EVENT = "flyer:user-data-changed";

export function isUserKey(key: string): boolean {
  return (
    key.length <= 16000 &&
    ([
      FILTERS_KEY,
      PROVINCE_KEY,
      PLAN_KEY,
      STATSCAN_LIST_KEY,
      CUSTOM_REFERENCES_KEY,
      FLYER_POSTAL_KEY,
    ].includes(key) ||
      key.startsWith(CHOICE_PREFIX) ||
      key.startsWith(FLYER_SELECTION_PREFIX))
  );
}
export interface UserRecord {
  key: string;
  value: string | null;
  version: number;
}
export interface UserSnapshot {
  records: UserRecord[];
  migrated: boolean;
}
export type ItemEditScope = {
  itemId: number;
  identity: string;
  previousArea?: string;
};
export type UserChange = UserRecord & { itemEdit?: ItemEditScope };
