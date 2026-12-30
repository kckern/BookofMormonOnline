import { useEffect, useRef, useState } from "react";
import labelOr from "src/views/Home/tiles/_ds/labelOr";
import { fetchStudyAlertPrefs, saveStudyAlertPrefs } from "src/models/studyAlerts";
import { STUDY_ALERT_COPY } from "./StudyAlertPreferences";
import "./StudyAlertPreferences.css";

// One-time share opt-in (spec 2026-11-30 §5.4, decision D2). Shown in the group
// bar to a member of an eligible (private) group whose sharing is off and who
// has not answered before. "Yes" and "Not now" both record prompted:true, so it
// never shows again. One fetch per sign-in; no polling.

// The server's `prompted` flag is the source of truth; this per-user local
// mirror only hides the prompt at once if the save fails or is slow.
const dismissedKey = (userId) => `bom.studyAlertsPrompted.${userId || "me"}`;
const readDismissed = (userId) => { try { return localStorage.getItem(dismissedKey(userId)) === "1"; } catch (_e) { return false; } };
const writeDismissed = (userId) => { try { localStorage.setItem(dismissedKey(userId), "1"); } catch (_e) { /* storage blocked */ } };

export function shouldPromptForStudyAlerts(prefs) {
  return !!prefs && !prefs.share && !prefs.prompted && (prefs.groups || []).length > 0;
}

export default function StudyAlertsPrompt({ token, userId }) {
  const [prefs, setPrefs] = useState(null);
  const [answered, setAnswered] = useState(() => readDismissed(userId));
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    if (!token || answered) return undefined;
    fetchStudyAlertPrefs(token)
      .then((p) => mounted.current && setPrefs(p))
      .catch(() => {});
    return () => { mounted.current = false; };
  }, [token, answered]);

  if (answered || !shouldPromptForStudyAlerts(prefs)) return null;

  const answer = (share) => {
    setAnswered(true);
    writeDismissed(userId);
    saveStudyAlertPrefs(token, share ? { share: true, prompted: true } : { prompted: true }).catch(() => {});
  };

  return (
    <div
      className="studyAlertsPrompt"
      role="region"
      aria-labelledby="studyAlertsPromptTitle"
      aria-describedby="studyAlertsPromptBody"
      onClick={(e) => e.stopPropagation()}
    >
      <p className="studyAlertsPrompt-title" id="studyAlertsPromptTitle">
        {labelOr("study_alerts_prompt", "Let your study group know when you start studying?")}
      </p>
      <p className="studyAlertsPrompt-body" id="studyAlertsPromptBody">{STUDY_ALERT_COPY.disclosure()}</p>
      <div className="studyAlertsPrompt-actions">
        <button type="button" className="studyAlertsPrompt-yes" onClick={() => answer(true)}>
          {labelOr("study_alerts_prompt_yes", "Yes, share")}
        </button>
        <button type="button" className="studyAlertsPrompt-no" onClick={() => answer(false)}>
          {labelOr("study_alerts_prompt_no", "Not now")}
        </button>
      </div>
    </div>
  );
}
