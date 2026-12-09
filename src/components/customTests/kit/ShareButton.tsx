/**
 * ShareButton — Share a test link (UX 3.10, 3.15, 7 "Share").
 *
 * Where the phone has a share sheet (navigator.share) it opens that: WhatsApp,
 * Telegram and the rest are already in it. Elsewhere, and whenever the sheet
 * refuses, a small popover offers WhatsApp (a wa.me link) and Copy link, with
 * the link itself on show for a by-hand copy, and says "Link copied".
 *
 * A test has no link until sharing is switched on for it, so `url` may be null
 * with `onPrepare` (the screen's custom_test_share call) making one on the
 * first tap. A share sheet opened after that round trip may be refused for
 * want of a fresh tap (Safari); that refusal lands in the popover, not in an
 * error. The student closing the sheet (AbortError) is an answer, not a failure.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Check, Copy, Loader2, MessageCircle, Share2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { GHOST_HOVER, OUTLINE_HOVER } from "./targets";

export type ShareChannel = "native" | "whatsapp" | "copy";

export type ShareButtonProps = {
    /** The share link, or null while the test has none. */
    url: string | null;
    /** The message before the link: "Try this SSC MTS test I made on MockSetu: 25 questions, 25 min." */
    text: string;
    title?: string;
    /** Makes the link when `url` is null. Resolve null to stop (the screen says why). */
    onPrepare?: () => Promise<string | null>;
    onShared?: (channel: ShareChannel) => void;
    label?: string;
    variant?: ButtonProps["variant"];
    disabled?: boolean;
    /**
     * Below this width the button is its icon alone, a square as tall as it is
     * (the label stays its accessible name): where Share sits beside a primary
     * whose label must never be cut. A fixed width, not a measurement, so Share
     * never switches between label and icon from one result to the next.
     */
    iconOnlyBelow?: 360 | 400;
    className?: string;
};

const COPIED_FOR = 2500;
/** Literal classes per width, so Tailwind sees them. */
const ICON_ONLY = {
    360: { button: "max-[359px]:aspect-square max-[359px]:gap-0 max-[359px]:px-0", label: "max-[359px]:sr-only" },
    400: { button: "max-[399px]:aspect-square max-[399px]:gap-0 max-[399px]:px-0", label: "max-[399px]:sr-only" },
} as const;
/** Open, the trigger is tinted, never a second filled purple button beside the screen's primary. Every variant gets it. */
const OPEN = "data-[state=open]:border-[#6C3EF4]/40 data-[state=open]:bg-[#6C3EF4]/10 data-[state=open]:text-[#5B2FE3]";

async function copyText(text: string, fallbackInput: HTMLInputElement | null): Promise<boolean> {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {
        // Denied (an insecure origin, a browser setting): try the old way.
    }
    if (!fallbackInput) return false;
    try {
        fallbackInput.focus();
        fallbackInput.select();
        return document.execCommand("copy");
    } catch {
        return false;
    }
}

const ShareButton = ({
    url,
    text,
    title,
    onPrepare,
    onShared,
    label = "Share",
    variant = "outline",
    disabled = false,
    iconOnlyBelow,
    className,
}: ShareButtonProps) => {
    const [open, setOpen] = useState(false);
    const [preparing, setPreparing] = useState(false);
    const [link, setLink] = useState<string | null>(url);
    const [copied, setCopied] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const copiedTimer = useRef<ReturnType<typeof setTimeout>>();
    const linkId = useId();

    useEffect(() => setLink(url), [url]);
    useEffect(() => () => clearTimeout(copiedTimer.current), []);

    // A second press while the link is being made does nothing (the button stays focusable meanwhile).
    const busy = useRef(false);
    const share = async () => {
        if (busy.current) return;
        let target = link;
        if (!target && onPrepare) {
            busy.current = true;
            setPreparing(true);
            try {
                target = await onPrepare();
            } catch {
                target = null;
            } finally {
                busy.current = false;
                setPreparing(false);
            }
            if (target) setLink(target);
        }
        if (!target) return;

        if (typeof navigator.share === "function") {
            try {
                await navigator.share({ title, text, url: target });
                onShared?.("native");
                return;
            } catch (e) {
                if ((e as { name?: string })?.name === "AbortError") return;
                // NotAllowedError and the rest: the popover below still works.
            }
        }
        setCopied(false);
        setOpen(true);
    };

    const whatsappHref = link ? `https://wa.me/?text=${encodeURIComponent(`${text} ${link}`)}` : undefined;

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant={variant}
                    // Not disabled while the link is made: a disabled button drops keyboard focus to the page.
                    disabled={disabled}
                    aria-disabled={preparing || undefined}
                    aria-busy={preparing || undefined}
                    // The popover is opened by share() alone, never by the trigger's own toggle.
                    onClick={(e) => {
                        e.preventDefault();
                        if (open) setOpen(false);
                        else void share();
                    }}
                    className={cn(
                        "h-11 shrink-0 rounded-xl",
                        variant === "outline" && OUTLINE_HOVER,
                        variant === "ghost" && GHOST_HOVER,
                        OPEN,
                        iconOnlyBelow && ICON_ONLY[iconOnlyBelow].button,
                        className,
                    )}
                >
                    {preparing ? <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Share2 aria-hidden="true" />}
                    <span className={iconOnlyBelow ? ICON_ONLY[iconOnlyBelow].label : undefined}>{label}</span>
                </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))] rounded-xl p-3">
                <div className="space-y-2">
                    <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                            onShared?.("whatsapp");
                            setOpen(false);
                        }}
                        className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 text-sm font-semibold text-[#073B1C] transition-colors hover:bg-[#1FBE5B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                        <MessageCircle aria-hidden="true" className="h-4 w-4" />
                        WhatsApp
                    </a>
                    <Button
                        type="button"
                        variant="outline"
                        className={cn("h-11 w-full rounded-xl", OUTLINE_HOVER)}
                        onClick={async () => {
                            if (!link) return;
                            const ok = await copyText(link, inputRef.current);
                            if (!ok) {
                                // Leave the link selected for a by-hand copy.
                                inputRef.current?.focus();
                                inputRef.current?.select();
                                return;
                            }
                            setCopied(true);
                            onShared?.("copy");
                            clearTimeout(copiedTimer.current);
                            copiedTimer.current = setTimeout(() => setCopied(false), COPIED_FOR);
                        }}
                    >
                        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                        {copied ? "Link copied" : "Copy link"}
                    </Button>
                    <label htmlFor={linkId} className="sr-only">
                        Link
                    </label>
                    <input
                        ref={inputRef}
                        id={linkId}
                        readOnly
                        value={link ?? ""}
                        onFocus={(e) => e.currentTarget.select()}
                        className="h-11 w-full truncate rounded-lg border border-border/60 bg-muted/40 px-2.5 text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <p role="status" className="sr-only">
                        {copied ? "Link copied" : ""}
                    </p>
                </div>
            </PopoverContent>
        </Popover>
    );
};

export default ShareButton;
