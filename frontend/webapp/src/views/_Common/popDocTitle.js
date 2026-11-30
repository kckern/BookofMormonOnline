import { processName, label } from "src/models/Utils";

/**
 * Document title while a people / places / matters / commentary popup is open.
 * Kept apart from PopUp.js because appController (in the entry chunk) calls it;
 * importing it from PopUp.js would drag every popup body, the study comments and
 * the rich-text editor into the entry chunk with it (ClickUp 14ymvzx7y60).
 */
export function setPopDocTitle(popUpData, type) {
  if (!popUpData) return null;
  let title = null;

  title = processName(popUpData?.name) || popUpData?.title;

  const short = popUpData?.publication?.source_short || "";
  if (type === "commentary")
    title =
      (short && short + ": ") +
      popUpData.title +
      " • " +
      label("commentary_on_x", [popUpData.reference]);

  if (title) document.title = title + " | " + label("home_title");
}
