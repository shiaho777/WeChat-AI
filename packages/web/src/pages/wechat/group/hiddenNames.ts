import atomWithStorage from "@/stateV2/atomWithStorage";
import { accountKey } from "@/stateV2/identity";

export const hiddenGroupNames = atomWithStorage<string[]>(accountKey("hiddenGroupNames"), []);
