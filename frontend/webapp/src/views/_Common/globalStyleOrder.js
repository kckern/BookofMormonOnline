// Global stylesheet ORDER for the entry CSS. Import-only; no code.
//
// Until ClickUp 14ymvzx7y60 the popup bodies, study hall, phone drawer and
// community feed were static imports of the app shell, so their stylesheets sat
// in the entry CSS, in this exact order, on every page. Several of those sheets
// leak global rules other pages now rely on (Home.css's .divImg on Contents and
// Facsimiles, SignIn.css's .btn.disabled on Read, TextContent.css's .card
// .scripture on Search, ...), and equal-specificity rules resolve by order.
// Their JavaScript is lazy now; importing the sheets here keeps the entry CSS
// byte-for-byte what it was (same rules, same cascade) so splitting the JS
// changes nothing visible. Imported from App.js right after the theme sheets,
// which is where this run of the original order began.
//
// To regenerate after a deliberate CSS change: build before/after and diff the
// entry stylesheet (build/static/css/index.*.css); see docs/reference/bundle-budget.md.
import "src/views/_Common/Loader/Style.css";
import "src/views/Page/TextContent.css";
import "src/views/_Common/Study/TagList.css";
import "src/views/_Common/Study/Study.css";
import "src/views/Read/Read.scss";
import "src/views/_Common/ScriptureExcerpt.css";
import "src/views/_Common/ScripturePopup.css";
import "src/views/Page/Narration.css";
import "yet-another-react-lightbox/styles.css";
import "src/views/_Common/Header.css";
import "src/views/_Common/Study/StudyHall.css";
import "src/views/_Common/Study/StudyInFeed.css";
import "src/views/_Common/ATV/VariantCompare.scss";
import "src/views/_Common/ATV/WitnessPeek.scss";
import "react-quill-new/dist/quill.snow.css";
import "src/views/_Common/Study/StudyGroupProgress.css";
import "cropperjs/dist/cropper.css";
import "src/views/User/PictureWithOverlay.css";
import "src/views/_Common/Study/StudyGroupAdmin.css";
import "src/views/_Common/ToggleSwitch.css";
import "src/views/_Common/Study/StudyGroupSelect.css";
import "src/views/_Common/Study/StudyGroupBar.scss";
import "src/views/_Common/Sidebar.css";
import "src/views/User/Victory.css";
import "src/views/_Common/EntityThumb.css";
import "src/views/_Common/entity/entityLists.css";
import "src/views/_Common/XrelSection.css";
import "src/views/_Common/PopUp.css";
import "react-modern-drawer/dist/index.css";
import "src/views/_Common/Drawer.css";
import "src/views/User/ProgressBox.css";
import "src/views/User/SignIn.css";
import "src/views/Home/StudyGroupFeed.css";
import "src/views/Home/Home.css";
import "src/views/Home/Home.m.css";
import "src/views/History/history-tokens.css";
import "src/views/History/ds/ds.css";
import "src/views/History/ds/document.css";
import "src/views/_Common/entity/EntityChooser.css";
import "src/views/_Common/Commentary.css";
