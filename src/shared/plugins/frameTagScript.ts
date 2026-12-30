import { AS_BUILT_WORDS, DEFAULT_WORDS } from "./bridge";

/**
 * Trusted bridge code that tags a card body's marked options - As built,
 * Recommended, and on a question the captain may skip its Default (INF-4425)
 * with the hollow ring a skip sends - spliced into `FRAME_FORM_SCRIPT`
 * (./frameFormScript.ts) where it reads the form's own helpers.
 */
export const FRAME_TAG_SCRIPT = `  // A question the captain may skip (INF-4425): not required, with an option
  // its author marked, on every card whatever its shape (INF-8777). A skip
  // sends that option, so the app tags it Default rather than Recommended.
  function skippable(group) {
    return !group.required && !group.staged && tagged(group);
  }
  // Nothing picked or written in it, and never changed by the captain: a
  // checkbox question emptied by hand is touched, and sends none.
  function untouched(group) {
    if (form.touched[group.name] || pickedWriteIn(group)) return false;
    return !group.controls.some(function (control) {
      var kind = kindOf(control);
      if (kind === "radio" || kind === "checkbox") return control.checked;
      if (kind === "select") return Array.prototype.some.call(control.options, function (option) { return option.selected && option.value !== ""; });
      return false;
    });
  }
  function skipped(group) {
    return skippable(group) && untouched(group);
  }
  // The captain's first tick in a checkbox question they may skip adds to
  // its Default rather than replacing it: a skip would have sent every
  // Default row, so the first tick ticks them too, where the captain sees
  // them and can untick any, so no tick silently drops a Default row.
  function keepDefaults(target) {
    if (kindOf(target) !== "checkbox" || !target.checked || form.touched[target.name]) return;
    var group = questions().find(function (group) { return group.name === target.name; });
    if (!group || !skippable(group)) return;
    var first = !group.controls.some(function (control) { return control !== target && kindOf(control) === "checkbox" && control.checked; });
    if (!first) return;
    group.controls.forEach(function (control) {
      if (kindOf(control) === "checkbox" && control.hasAttribute("data-inf-recommended")) control.checked = true;
    });
  }
  // The app's own lines under a select, As built first, then Recommended, then the advocate's.
  var SELECT_TAGS = ["data-inf-as-built", "data-inf-recommendation", "data-inf-advocate-line"];
  function isSelectTag(element) {
    return element && SELECT_TAGS.some(function (attribute) { return element.hasAttribute(attribute); });
  }
  function tagSelect(select, mark, attribute, word) {
    var options = Array.from(select.options).filter(function (option) { return option.hasAttribute(mark); });
    var tag = null;
    var end = select;
    for (var next = select.nextElementSibling; isSelectTag(next); next = next.nextElementSibling) {
      if (next.hasAttribute(attribute)) tag = next;
      end = next;
    }
    if (!tag) {
      if (!options.length) return;
      tag = document.createElement("span");
      tag.setAttribute(attribute, "");
      (attribute === SELECT_TAGS[0] ? select : end).after(tag);
    }
    var text = options.length ? word + ": " + options.map(words).join(", ") : "";
    if (tag.textContent !== text) tag.textContent = text;
  }
  // A tag is generated text in the label wrapping its control, part of the
  // control's accessible name. Chromium (Android System WebView 133 at least)
  // does not name a control again when that text changes, so a tag landing
  // after the frame's first accessibility pass stays out of what a screen
  // reader hears until something else touches the control. An attribute
  // change on the control itself makes Chromium name it again; aria-busy,
  // flipped and put back in one task, leaves it as it was.
  function rename(control) {
    var busy = control.getAttribute("aria-busy");
    control.setAttribute("aria-busy", busy === "true" ? "false" : "true");
    if (busy === null) control.removeAttribute("aria-busy");
    else control.setAttribute("aria-busy", busy);
  }
  // An option's tags follow its title, the words before its first line break
  // or block, such as a description under it, however deep in the author's own
  // elements. A label's own ::before and ::after sit at its very start and
  // end, so the tags ride a span of the app's own at the title's end: As
  // built its ::before, Recommended or Default its ::after. A span already in
  // place is left alone, since moving it would wake the form's watch, which
  // places it again.
  var OPTION_TAGS = ["data-inf-current-label", "data-inf-recommended-label", "data-inf-default-label"];
  function titleEnd(owner, control) {
    var said = false;
    function find(at) {
      for (var child = at.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 3 && child.data.trim()) said = true;
        if (child.nodeType !== 1 || child === control || child.hasAttribute("data-inf-option-tags")) continue;
        if (child.tagName === "BR") return { at: at, before: child };
        // The control floats, which makes it a block; anything out of the flow
        // is no line of the label's.
        var style = getComputedStyle(child);
        if (style.display === "none" || style.float !== "none" || style.position === "absolute" || style.position === "fixed") continue;
        var block = !/^(inline|contents)/.test(style.display);
        if (block && said) return { at: at, before: child };
        var end = find(child);
        if (end) return end;
        // A block holding the title's words and no more ends them itself.
        if (block && said) return { at: child, before: null };
      }
      return null;
    }
    return find(owner) || { at: owner, before: null };
  }
  function placeTags(owner, control) {
    var tags = owner.querySelector("[data-inf-option-tags]");
    if (!advocateRoom(control) && !OPTION_TAGS.some(function (mark) { return owner.hasAttribute(mark); })) {
      if (tags) { tags.remove(); rename(control); }
      return;
    }
    if (!tags) {
      tags = document.createElement("span");
      tags.setAttribute("data-inf-option-tags", "");
    }
    var end = titleEnd(owner, control);
    if (tags.parentNode === end.at && tags.nextSibling === end.before) return;
    end.at.insertBefore(tags, end.before);
    rename(control);
  }
  // Recommended is the author's pick; As built (data-inf-current) is what the
  // code does now. Both only tag: neither picks an option nor joins the
  // answer. On a question the captain may skip, the author's pick is its
  // Default (INF-4425): what a skip sends, drawn as a hollow ring while the
  // question is untouched. A past card shows the ring nowhere, and keeps its
  // tags when it is dressed again after its controls are locked.
  function tagRecommendations() {
    var groups = {};
    questions(form.locked).forEach(function (group) { groups[group.name] = group; });
    function label(control, mark, on) {
      Array.from(control.labels || []).forEach(function (owner) {
        if (on && !owner.hasAttribute(mark)) owner.setAttribute(mark, "");
        else if (!on && owner.hasAttribute(mark)) owner.removeAttribute(mark);
        else return;
        rename(control);
      });
    }
    document.querySelectorAll("input[data-inf-current]:is([type=radio], [type=checkbox])").forEach(function (control) {
      label(control, "data-inf-current-label", true);
    });
    document.querySelectorAll("input:is([type=radio], [type=checkbox])").forEach(function (control) {
      var marked = control.hasAttribute("data-inf-recommended");
      var group = groups[control.name];
      var asDefault = marked && Boolean(group) && skippable(group);
      label(control, "data-inf-recommended-label", marked && !asDefault);
      label(control, "data-inf-default-label", asDefault);
      var ring = asDefault && !form.locked && untouched(group);
      if (ring !== control.hasAttribute("data-inf-default-ring")) control.toggleAttribute("data-inf-default-ring", ring);
    });
    document.querySelectorAll("input:is([type=radio], [type=checkbox])").forEach(function (control) {
      Array.from(control.labels || []).forEach(function (owner) { placeTags(owner, control); });
    });
    document.querySelectorAll("select").forEach(function (select) {
      var group = groups[select.name];
      tagSelect(select, "data-inf-current", "data-inf-as-built", ${JSON.stringify(AS_BUILT_WORDS)});
      tagSelect(select, "data-inf-recommended", "data-inf-recommendation", group && skippable(group) ? ${JSON.stringify(DEFAULT_WORDS)} : "Recommended");
    });
    tagTradeoffs();
    drawAdvocate();
  }
  // The tradeoff chart (docs/card-authoring.md, "The tradeoff chart"): each
  // option's mark on it follows the option it stands for - filled while that
  // option is picked, and its Recommended pill worded Default where the
  // option's own is. The marks come drawn from the markup; only these two
  // states are the script's.
  function tradeoffChoice(mark) {
    var value = mark.getAttribute("data-inf-tradeoff-pick");
    var scope = mark.closest("fieldset") || document;
    return Array.from(scope.querySelectorAll("input:is([type=radio], [type=checkbox])")).find(function (control) {
      return control.value === value;
    }) || null;
  }
  function tagTradeoffs() {
    document.querySelectorAll("[data-inf-tradeoff-pick]").forEach(function (mark) {
      var control = tradeoffChoice(mark);
      var picked = Boolean(control && control.checked);
      if (picked !== mark.hasAttribute("data-inf-tradeoff-picked")) mark.toggleAttribute("data-inf-tradeoff-picked", picked);
      var asDefault = Boolean(control && Array.from(control.labels || []).some(function (owner) { return owner.hasAttribute("data-inf-default-label"); }));
      if (asDefault !== mark.hasAttribute("data-inf-tradeoff-default")) mark.toggleAttribute("data-inf-tradeoff-default", asDefault);
      var focused = Boolean(control && control === document.activeElement && control.matches(":focus-visible"));
      if (focused !== mark.hasAttribute("data-inf-tradeoff-focused")) mark.toggleAttribute("data-inf-tradeoff-focused", focused);
    });
  }
  // A press on an option's mark picks the option, or clears it once picked,
  // as a press on its row would; the option's own control stays the
  // keyboard's way to it.
  function pickTradeoff(event) {
    var mark = event.target && event.target.closest ? event.target.closest("[data-inf-tradeoff-pick]") : null;
    if (!mark || form.locked) return;
    var control = tradeoffChoice(mark);
    if (!control || control.disabled) return;
    pressOption(control);
  }
  // The words of the option a skip sends, as a pick of it would read.
  function defaultLabel(group, value) {
    for (var i = 0; i < group.controls.length; i++) {
      var control = group.controls[i];
      var kind = kindOf(control);
      if ((kind === "radio" || kind === "checkbox") && control.value === value) return labelOf(control);
      if (kind === "select") {
        for (var j = 0; j < control.options.length; j++) if (control.options[j].value === value) return words(control.options[j]);
      }
    }
    return "";
  }`;
