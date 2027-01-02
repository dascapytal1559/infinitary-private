/** The mark's own pink in each mode, in no color theme's tokens, so it never reads as one of the app's own states. */
export const ADVOCATE_COLORS = { dark: "#ff8fc8", light: "#b8297a" } as const;

/**
 * Trusted bridge code that draws the advocate's mark on the choices a card body offers
 * (docs/card-authoring.md, "The advocate's mark"), spliced into `FRAME_FORM_SCRIPT`
 * (./frameFormScript.ts) beside the option tags it stands among. It only draws: no option is
 * picked, filled in, moved or held by it. Every part of the mark is an attribute or generated
 * content, never a text node, since a question's words are read from its label's text and go to
 * the agent with the answer.
 */
export const FRAME_ADVOCATE_SCRIPT = `  // While the switch is on every choice keeps the mark's room, so a guess that lands late moves nothing.
  var advocate = { on: false, mark: null };
  // Whether a mark here carries the card's percent, as the host last heard it, so its guessed button carries the
  // percent when none does; null until the body has drawn the mark it was last handed.
  var advocateTold = null;
  function hearAdvocate(data) {
    var mark = data.mark;
    advocate = {
      on: data.on === true,
      mark: mark && Array.isArray(mark.fields) && typeof mark.percent === "number" ? mark : null
    };
    advocateTold = null;
    if (!form.on) return;
    tagRecommendations();
    ownDrawing();
  }
  // A mark and its label are the app's own drawing, so they count as no change of the card and no act of the captain's.
  function ownDrawing() {
    sizeWatch.takeRecords();
    resize();
  }
  function advocateRoom(control) {
    return advocate.on && Boolean(control.name) && !form.staged[control.name] && !isWriteIn(control);
  }
  function advocateGuesses(control, value) {
    return Boolean(advocate.mark) && advocateRoom(control) && advocate.mark.fields.some(function (row) {
      return row.field === control.name && row.value === value;
    });
  }
  function setOrDrop(element, name, value) {
    if (value === null) {
      if (element.hasAttribute(name)) element.removeAttribute(name);
    } else if (element.getAttribute(name) !== value) element.setAttribute(name, value);
  }
  function advocateSlot(parent, before) {
    var slot = parent.querySelector("[data-inf-advocate-room]");
    if (slot) return slot;
    slot = document.createElement("span");
    slot.setAttribute("data-inf-advocate-room", "");
    parent.insertBefore(slot, before || null);
    return slot;
  }
  // The app's label for a mark's words on rest (docs/keyboard.md, "Facts shown on rest"), drawn in this page, which the
  // window's own label cannot reach. It stands outside the body, so no reading of the card's words holds it.
  var advocateLabel = { node: null, at: null, say: "", wait: 0, goneAt: -Infinity };
  // Each mark's control, whose focus shows the mark's label.
  var advocateOwners = new WeakMap();
  function showAdvocateLabel() {
    var slot = advocateLabel.at;
    var node = advocateLabel.node;
    if (!node) {
      node = advocateLabel.node = document.createElement("div");
      node.setAttribute("aria-hidden", "true");
      document.documentElement.appendChild(node);
    }
    node.setAttribute("data-inf-advocate-label", advocateLabel.say);
    node.hidden = false;
    var box = slot.getBoundingClientRect();
    var left = Math.min(document.documentElement.clientWidth - 8 - node.offsetWidth, (box.left + box.right - node.offsetWidth) / 2);
    var top = box.bottom + 6;
    if (top + node.offsetHeight > window.innerHeight - 8) top = box.top - 6 - node.offsetHeight;
    node.style.left = Math.round(Math.max(8, left)) + "px";
    node.style.top = Math.round(Math.max(8, top)) + "px";
    ownDrawing();
  }
  function restAdvocate(slot) {
    // A label showing, or gone under 400 ms ago, moves over at once, as the window's does (LABEL_RECENT_MS).
    var recent = leaveAdvocate() || performance.now() - advocateLabel.goneAt < 400;
    advocateLabel.at = slot;
    advocateLabel.say = slot.getAttribute("aria-label");
    if (recent) showAdvocateLabel();
    else advocateLabel.wait = setTimeout(showAdvocateLabel, parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--delay-label")) || 0);
  }
  function leaveAdvocate() {
    clearTimeout(advocateLabel.wait);
    advocateLabel.at = null;
    if (!advocateLabel.node || advocateLabel.node.hidden) return false;
    advocateLabel.node.hidden = true;
    advocateLabel.goneAt = performance.now();
    ownDrawing();
    return true;
  }
  function advocateMarkUnder(target) {
    return target && target.closest ? target.closest("[data-inf-advocate]") : null;
  }
  // A charted option's own row is out of view, so its mark on the chart speaks for it.
  function advocateMarkOf(control) {
    return Array.from(document.querySelectorAll("[data-inf-advocate]")).find(function (slot) {
      return slot === control || (advocateOwners.get(slot) === control && !slot.closest("[data-inf-tradeoff-charted]"));
    });
  }
  document.addEventListener("pointerover", function (event) {
    var slot = advocateMarkUnder(event.target);
    if (slot && event.pointerType === "mouse" && slot !== advocateLabel.at) restAdvocate(slot);
  });
  document.addEventListener("pointerout", function (event) {
    if (advocateLabel.at && advocateMarkUnder(event.target) === advocateLabel.at) leaveAdvocate();
  });
  document.addEventListener("focusin", function (event) {
    var slot = event.target.matches(":focus-visible") && advocateMarkOf(event.target);
    if (slot) restAdvocate(slot);
  });
  document.addEventListener("focusout", function (event) {
    if (advocateLabel.at && advocateMarkOf(event.target) === advocateLabel.at) leaveAdvocate();
  });
  document.addEventListener("keydown", function (event) {
    // The Esc that lets the label go does nothing else.
    if (leaveAdvocate() && event.key === "Escape") quieted = event;
  }, true);
  document.addEventListener("pointerdown", leaveAdvocate, true);
  document.addEventListener("scroll", leaveAdvocate, true);
  window.addEventListener("blur", leaveAdvocate);
  // The percent is for the whole card, so only the first mark carries it.
  function drawAdvocateMark(slot, control, guessed, first, option) {
    var mark = advocate.mark;
    var say = guessed ? (option ? option + ". " : "") + (first ? mark.say : mark.sayAlone) : null;
    var changed = slot.getAttribute("aria-label") !== say;
    setOrDrop(slot, "data-inf-advocate", guessed ? (mark.notSure ? "not-sure" : "sure") : null);
    setOrDrop(slot, "data-inf-advocate-percent", guessed && first ? mark.percent + "%" : null);
    setOrDrop(slot, "role", guessed ? "img" : null);
    setOrDrop(slot, "aria-label", say);
    // A past card's controls are disabled, so there the mark is a Tab stop of its own.
    setOrDrop(slot, "tabindex", guessed && form.locked && !slot.closest("[data-inf-tradeoff-charted]") ? "0" : null);
    advocateOwners.set(slot, control);
    return changed;
  }
  function drawAdvocate() {
    var counted = false;
    document.querySelectorAll("input[name]:is([type=radio], [type=checkbox]), select[name]").forEach(function (control) {
      var drawn = control.tagName === "SELECT" ? drawAdvocateLine(control, !counted) : drawAdvocateOption(control, !counted);
      if (drawn) counted = true;
    });
    document.querySelectorAll("[data-inf-tradeoff-pick]").forEach(function (pick) {
      var words = pick.querySelector("[data-inf-tradeoff-words]");
      var control = tradeoffChoice(pick);
      if (!words) return;
      if (!control || !advocateRoom(control)) {
        dropAdvocate(words);
        return;
      }
      var tags = words.querySelector("[data-inf-tradeoff-tags]");
      var slot = tags ? advocateSlot(tags) : advocateSlot(words, words.querySelector("[data-inf-tradeoff-description]"));
      var twin = Array.from(control.labels || []).map(function (owner) { return owner.querySelector("[data-inf-advocate-room]"); }).find(Boolean);
      drawAdvocateMark(slot, control, advocateGuesses(control, control.value), Boolean(twin && twin.hasAttribute("data-inf-advocate-percent")));
    });
    if (advocate.on && counted !== advocateTold) {
      advocateTold = counted;
      post({ type: "advocate-drawn", percent: counted });
    }
    var at = advocateLabel.at;
    if (at && (!at.isConnected || at.getAttribute("aria-label") !== advocateLabel.say)) leaveAdvocate();
  }
  function dropAdvocate(owner) {
    var slot = owner.querySelector("[data-inf-advocate-room]");
    if (slot) slot.remove();
    return Boolean(slot);
  }
  function drawAdvocateOption(control, first) {
    var guessed = advocateGuesses(control, control.value);
    var drawn = false;
    Array.from(control.labels || []).forEach(function (owner) {
      var tags = owner.querySelector("[data-inf-option-tags]");
      if (!tags) return;
      if (!advocateRoom(control)) {
        if (dropAdvocate(tags)) rename(control);
        return;
      }
      if (drawAdvocateMark(advocateSlot(tags), control, guessed, first)) rename(control);
      drawn = drawn || guessed;
    });
    return drawn;
  }
  // A closed select shows no option's row, so its mark sits on a line under it with the option's words.
  function drawAdvocateLine(select, first) {
    var end = select;
    var line = null;
    for (var next = select.nextElementSibling; isSelectTag(next); next = next.nextElementSibling) {
      if (next.hasAttribute("data-inf-advocate-line")) line = next;
      end = next;
    }
    if (!advocateRoom(select)) {
      if (line) line.remove();
      return false;
    }
    if (!line) {
      line = document.createElement("span");
      line.setAttribute("data-inf-advocate-line", "");
      end.after(line);
    }
    var options = Array.from(select.options).filter(function (option) { return !isWriteIn(option) && advocateGuesses(select, option.value); });
    var said = options.map(words).join(", ");
    drawAdvocateMark(advocateSlot(line), select, options.length > 0, first, said);
    setOrDrop(line, "data-inf-advocate-option", said || null);
    return options.length > 0;
  }`;
