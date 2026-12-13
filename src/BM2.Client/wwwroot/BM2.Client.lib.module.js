// Blazor JS initializer. Registers the service worker (fast start, see wwwroot/service-worker.js) on every page.
export function afterWebStarted() {
    if (!navigator.serviceWorker) return;
    // Locally every rebuild changes the fingerprints and the dev certificate can block worker fetches, which
    // leaves the app half-loaded; keep the worker for deployed hosts only and remove a stale local one.
    if (["localhost", "127.0.0.1"].includes(location.hostname)) {
        navigator.serviceWorker.getRegistrations().then(regs => regs.forEach(r => r.unregister()));
        return;
    }
    navigator.serviceWorker.register("/service-worker.js", { scope: "/" })
        .catch(error => console.warn("Service worker registration failed", error));
}

// WebAssembly replaces the prerendered markup when it starts; that swap must not animate.
// Afterwards new page content inside <main> gets .page-enter (entrance animation in css/motion.css).
export function afterWebAssemblyStarted() {
    document.addEventListener("beforeinput", blockInvalidMoney);
    document.addEventListener("input", cleanMoney);
    document.addEventListener("mousedown", keepMoneyFocus);
    document.addEventListener("click", insertMoneyOperator);
    document.addEventListener("keydown", keepComboboxEnter);
    document.addEventListener("click", slideOnClick, true);
    watchMarquees();
    watchKeyboard();

    setTimeout(() => {
        document.documentElement.classList.add("motion-ready");

        const main = document.getElementById("main");
        if (!main) return;

        new MutationObserver(records => {
            let index = 0;
            for (const record of records) {
                for (const node of record.addedNodes) {
                    if (!(node instanceof HTMLElement) || document.documentElement.dataset.slide) continue;
                    node.style.setProperty("--enter-delay", `${Math.min(index++, 3) * 50}ms`);
                    node.classList.add("page-enter");
                }
            }
        }).observe(main, { childList: true });
    }, 400);
}

// The on-screen keyboard overlays the page instead of resizing it; --keyboard (its height) lifts bottom sheets above it.
function watchKeyboard() {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const sync = () => document.documentElement.style.setProperty(
        "--keyboard", `${Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop))}px`);
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
}

// In-app navigation slides the page content (View Transitions; see css/motion.css): between main tabs toward the
// tapped tab, from a subpage to a tab back, any other app link forward, and BackButton (window.bm2Back) back.
const tabs = ["", "records", "stats", "more"];
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const tabIndex = href => tabs.indexOf(new URL(href, document.baseURI).pathname.replace(/^\/|\/$/g, ""));
const canSlide = () => !!document.startViewTransition && !!window.Blazor?.navigateTo && !reducedMotion.matches;

window.bm2Back = () => canSlide() ? slide("back", () => history.back()) : history.back();

function slideOnClick(event) {
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    // Links in sheets, downloads and BackButton (data-back) keep their own handling.
    if (!link || !canSlide() || link.target || link.hasAttribute("download") || link.hasAttribute("data-back")
        || link.closest("dialog") || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
    }

    const url = new URL(link.href, document.baseURI);
    // Same page with other filters, and the server-rendered account pages, don't slide.
    if (url.origin !== location.origin || url.pathname === location.pathname || /^\/account\//i.test(url.pathname)) return;

    const from = tabIndex(location.href);
    const to = tabIndex(link.href);
    const direction = to < 0 ? "forward" : from < 0 || to < from ? "back" : "forward";

    // Navigate ourselves (before Blazor sees the click) so the old page is captured first.
    event.preventDefault();
    event.stopPropagation();
    slide(direction, () => window.Blazor.navigateTo(link.href));
}

function slide(direction, navigate) {
    const root = document.documentElement;
    root.dataset.slide = direction;

    const main = document.getElementById("main");
    let stalled;
    const transition = document.startViewTransition(() => new Promise(resolve => {
        clearTimeout(stalled);
        const done = () => {
            observer.disconnect();
            resolve();
        };
        const observer = new MutationObserver(done);
        observer.observe(main, { childList: true });
        setTimeout(done, 300);
        navigate();
    }));
    // Without rendered frames (busy or hidden page) the old page is never captured; skipping runs the navigation now.
    stalled = setTimeout(() => transition.skipTransition(), 600);
    // An aborted transition (e.g. a second tap) rejects these promises; the navigation itself still happens.
    transition.ready.catch(() => {});
    transition.finished.catch(() => {}).finally(() => delete root.dataset.slide);
}

// Enter on a highlighted combobox suggestion, or in a field marked data-enter-picks, picks (in Blazor) instead of
// submitting the form; cancelling keydown also stops the keypress that would reach a refocused form field.
function keepComboboxEnter(event) {
    const input = event.target;
    if (event.key === "Enter" && input instanceof HTMLInputElement
        && (input.hasAttribute("data-enter-picks")
            || (input.getAttribute("role") === "combobox" && input.getAttribute("aria-activedescendant")))) {
        event.preventDefault();
    }
}

// Amount fields (data-money="<decimals>"): numbers with one "," or "." separator and at most <decimals> places,
// or simple arithmetic of them (42x4, 1923-234) that the field works out when left.
function moneyRules(input) {
    const decimals = Number(input.dataset.money) || 0;
    const sign = input.hasAttribute("data-money-negative") ? "-?" : "";
    const start = `^${sign}(?![-+*/x×÷])`; // no leading operator
    const number = `\\d*([.,]\\d{0,${decimals}})?`;
    return { decimals, pattern: new RegExp(`${start}${number}([-+*/x×÷]${number})*$`, "i") };
}

// Typed characters that would break the format never land, so the caret does not jump.
function blockInvalidMoney(event) {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.dataset.money || event.data == null || !event.inputType.startsWith("insert")) {
        return;
    }

    // Longer insertions (paste, keyboard suggestions, dictation) go through and get cleaned on input.
    const next = input.value.slice(0, input.selectionStart) + event.data + input.value.slice(input.selectionEnd);
    if (event.data.length === 1 && !moneyRules(input).pattern.test(next)) {
        event.preventDefault();
    }
}

// Operator buttons by an amount field: a tap keeps the field focused (and the phone keyboard open).
function keepMoneyFocus(event) {
    if (event.target instanceof Element && event.target.closest(".money-input__ops")) {
        event.preventDefault();
    }
}

// Adds the operator at the caret: after the number when it is all selected, in place of an operator just typed.
function insertMoneyOperator(event) {
    const button = event.target instanceof Element ? event.target.closest("[data-money-op]") : null;
    const input = button?.closest(".money-input").querySelector("input");
    if (!input) {
        return;
    }

    input.focus();
    const end = input.selectionEnd;
    const before = input.value.slice(0, end).replace(/[-+*/x×÷]$/i, "");
    if (!/\d/.test(before)) {
        return;
    }

    // execCommand counts as typing, so leaving the field still fires "change".
    input.setSelectionRange(before.length, end);
    document.execCommand("insertText", false, button.dataset.moneyOp);
}

// Fallback for what beforeinput cannot stop (pastes, Android composition): "1 234,567" becomes "1234,56".
// A paste keeps its last separator as the decimal one; typing keeps the first, so "12,3" + "." stays "12,3".
// Arithmetic keeps its operators and each number is cleaned on its own: "42 x 4" becomes "42x4".
function cleanMoney(event) {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.dataset.money) {
        return;
    }

    const { decimals, pattern } = moneyRules(input);
    const value = input.value;
    if (pattern.test(value)) {
        return;
    }

    const pasted = event.inputType === "insertFromPaste" || event.inputType === "insertFromDrop";
    const cleanNumber = text => {
        const at = pasted ? Math.max(text.lastIndexOf("."), text.lastIndexOf(",")) : text.search(/[.,]/);
        if (at < 0) {
            return text;
        }

        const whole = text.slice(0, at).replace(/[.,]/g, "");
        return whole + text[at] + text.slice(at + 1).replace(/[.,]/g, "").slice(0, decimals);
    };

    let text = value.replace(/[−–]/g, "-").replace(/[^\d.,+*/x×÷-]/gi, "");
    const negative = input.hasAttribute("data-money-negative") && text.startsWith("-");
    text = text.replace(/^[-+*/x×÷]+/i, "");
    if (pasted) {
        text = text.replace(/[-+*/x×÷]+$/i, "");
    }

    const cleaned = (negative ? "-" : "") + text.split(/([-+*/x×÷])/i).map(cleanNumber).join("");
    const caret = Math.min(cleaned.length, Math.max(0, (input.selectionStart ?? value.length) - (value.length - cleaned.length)));
    input.value = cleaned;
    input.setSelectionRange(caret, caret);
}

// .marquee boxes whose text doesn't fit get [data-marquee] and scroll vars (css: .marquee); reduced motion keeps the ellipsis.
function watchMarquees() {
    let queued = false;
    const measure = () => {
        queued = false;
        for (const box of document.querySelectorAll(".marquee")) {
            const inner = box.firstElementChild;
            // offsetWidth ignores the running transform, so measuring doesn't feed back into the animation.
            const overflow = inner && !reducedMotion.matches ? Math.ceil(inner.offsetWidth - box.clientWidth) : 0;
            if (overflow > 1) {
                const shift = `-${overflow}px`;
                if (box.style.getPropertyValue("--marquee-shift") !== shift) {
                    box.style.setProperty("--marquee-shift", shift);
                    // The scroll is 30% of the loop at about 25 px/s.
                    box.style.setProperty("--marquee-time", `${Math.max(6, overflow / 25 / 0.3).toFixed(1)}s`);
                }
                box.dataset.marquee = "";
            } else if (box.dataset.marquee !== undefined) {
                delete box.dataset.marquee;
            }
        }
    };
    const queue = () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(measure);
    };

    new MutationObserver(queue).observe(document.body, { childList: true, subtree: true, characterData: true });
    window.addEventListener("resize", queue);
    reducedMotion.addEventListener("change", queue);
    document.fonts?.ready.then(queue);
    queue();
}
