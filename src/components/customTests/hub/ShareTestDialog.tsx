/**
 * ShareTestDialog — Share, from a card's ⋯ menu.
 *
 * A menu item cannot be the kit's ShareButton (the share sheet needs a tap of
 * its own, and the popover needs a button to hang from), so the menu opens
 * this small dialog: the test, the message a friend will get, and the
 * ShareButton. The link is made on that tap if the test has none yet
 * (useShareLink, which also says why when sharing is paused).
 */
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import CtDialogContent from "@/components/customTests/kit/CtDialogContent";
// By file, not the kit's index (which drags in the maths renderer): see CustomTests.tsx.
import ShareButton from "@/components/customTests/kit/ShareButton";
import { focusBack, useShareLink } from "@/components/customTests/test/TestActions";
import { ctShareUrl } from "@/lib/customTests/routes";
import { categoriesLabel, shareText } from "@/lib/customTests/names";
import type { CtTestSummary } from "@/lib/customTests/types";
import { testMinutes } from "./hubModel";

export type ShareTestDialogProps = {
    test: CtTestSummary | null;
    onClose: () => void;
    /** Where focus goes on close: the ⋯ that opened it (see RenameTestDialogProps). */
    returnFocus?: () => HTMLElement | null;
};

const ShareTestDialog = ({ test, onClose, returnFocus }: ShareTestDialogProps) => {
    const { prepare } = useShareLink();
    // The message without its link: ShareButton puts the link after it.
    const message = test
        ? shareText({ category: categoriesLabel(test.categories), n: test.question_count, minutes: testMinutes(test), link: "" }).trim()
        : "";

    return (
        <Dialog open={!!test} onOpenChange={(open) => !open && onClose()}>
            <CtDialogContent className="w-[calc(100vw-2rem)] max-w-md rounded-2xl" onCloseAutoFocus={focusBack(returnFocus)}>
                {test && (
                    <>
                        <DialogHeader className="space-y-2 text-left">
                            <DialogTitle className="pr-8 leading-snug">{test.name}</DialogTitle>
                            <DialogDescription>{message}</DialogDescription>
                        </DialogHeader>
                        <ShareButton
                            url={test.share_code ? ctShareUrl(test.share_code) : null}
                            text={message}
                            title={test.name}
                            onPrepare={() => prepare(test)}
                            variant="default"
                            className="w-full bg-[#6C3EF4] font-semibold text-white hover:bg-[#5B2FE3]"
                        />
                    </>
                )}
            </CtDialogContent>
        </Dialog>
    );
};

export default ShareTestDialog;
