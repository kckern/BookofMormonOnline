import { Suspense } from "react";
import lazyOptional from "src/utils/lazyOptional";

// Lazy: both dialogs stay hidden until a "showDeleteAlert" / invite-link event,
// and they carry react-bootstrap-sweetalert and the QR-code renderer, which
// otherwise sit in the entry chunk for every visitor (ClickUp 14ymvzx7y60).
// They mount (and start listening) as soon as their chunk lands, right after
// startup and long before anyone can open a menu that fires those events.
const InviteLinkModal = lazyOptional(() => import("./Components/InviteLink"));
const DeleteConfirmAlert = lazyOptional(() => import("./Components/DeleteConfirmAlert"));

export default function AppModal() {
    return (
        <Suspense fallback={null}>
            <DeleteConfirmAlert />
            <InviteLinkModal />
        </Suspense>
    )
}
