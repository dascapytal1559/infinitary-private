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
  function hearAdvocate(data) {
    var mark = data.mark;
    advocate = {
      on: data.on === true,
      mark: mark && Array.isArray(mark.fields) && typeof mark.percent === "number" ? mark : null
    };
    if (!form.on) return;
    tagRecommendations();
    // A mark is the app's own drawing, so it counts as no change of the card and no act of the captain's.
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
  // The percent is for the whole card, so only the first mark carries it.
  function drawAdvocateMark(slot, guessed, first, option) {
    var mark = advocate.mark;
    var say = guessed ? (option ? option + ". " : "") + (first ? mark.say : mark.sayAlone) : null;
    var changed = slot.getAttribute("aria-label") !== say;
    setOrDrop(slot, "data-inf-advocate", guessed ? (mark.notSure ? "not-sure" : "sure") : null);
    setOrDrop(slot, "data-inf-advocate-percent", guessed && first ? mark.percent + "%" : null);
    setOrDrop(slot, "role", guessed ? "img" : null);
    setOrDrop(slot, "aria-label", say);
    setOrDrop(slot, "title", say);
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
      drawAdvocateMark(slot, advocateGuesses(control, control.value), Boolean(twin && twin.hasAttribute("data-inf-advocate-percent")));
    });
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
      if (drawAdvocateMark(advocateSlot(tags), guessed, first)) rename(control);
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
    drawAdvocateMark(advocateSlot(line), options.length > 0, first, said);
    setOrDrop(line, "data-inf-advocate-option", said || null);
    return options.length > 0;
  }`;
