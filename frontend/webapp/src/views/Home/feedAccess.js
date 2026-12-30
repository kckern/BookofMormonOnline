import { useMemo } from "react";
import { useAppController } from "src/contexts/AppControllerContext";
import { randomHex } from "src/models/randomHex";

export function useFeedAccess(unlisted = false) {
  const { user, studyGroup } = useAppController().states;
  const session = useMemo(() => randomHex(16), [user.user, user.social?.user_id, user.token]);
  const joined = new Set();
  if (user.user && user.token && !unlisted) {
    for (const group of studyGroup?.groupList || []) {
      if (group.myMemberState === "joined" && ["private", "solo"].includes(group.customType) &&
          !studyGroup.pendingGroupUrls?.includes(group.url)) joined.add(group.url);
    }
  }
  return {
    session,
    key: JSON.stringify([session, unlisted, ...[...joined].sort()]),
    readable: group => group && (unlisted || ["open", "public"].includes(group.privacy) || joined.has(group.url)),
  };
}
