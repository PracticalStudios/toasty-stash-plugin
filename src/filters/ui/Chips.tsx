/**
 * FD-11b Chips.tsx: the chip strip of the Feed filter window's criteria panel (C-F63) and its three chips: the Saved
 * chip (C-F64), the search chip (C-F66) and the applied criterion chip (C-F65). Plus the criterion label table the
 * panel's chips and rows use (BrowseStrings.criterionLabel).
 * App: features/browse/ui/filter_panel.dart:142-165 (strip order), 250-269 (_appliedChip), 274-297 (_ChipStrip),
 * 305-447 (FilterPanelChip); browse_strings.dart:122-161 (criterionLabel), 340-352 (criterionChip).
 * Drawing: prototype specimens/feed3.html C-F63..C-F66, components/feed-filter.css (src/ui/feed/fd-11b.css) and the
 * kit's chips (src/ui/chips/ui-02.css).
 *
 * Rules:
 *  - Order: Saved, then this type's search chip, then one chip per criterion in the criteria's order (fp:142-165).
 *  - The Saved chip reads the picked saved filter's name while the criteria still equal it, else "Saved"; a tap opens
 *    the saved filters (fp:144-152). It has no x.
 *  - The search chip shows the saved filter's search text with a search icon; its x removes it (fp:153-163).
 *  - A criterion chip reads "{label}: {value}" (the label alone when the value text is empty); an unsupported one reads
 *    "{label} (not supported)" with the warning mark and has no editor (browse_strings.dart:348-351; fp:255, 380-387).
 *    A tap opens its editor when it has one; a chip without one is not pressable; the x always removes (fp:261-267).
 *  - Spoken: Saved -> "Saved" or "Saved filter: {name}"; search -> "Search: {q}"; criterion -> "Edit {label}" or
 *    "{label} (not supported)"; each x -> "Remove {label}" (fp:149-161, 262-266).
 */
import * as React from "react";
import { Chip } from "../../ui/Chip";
import { Pressable, classes } from "../../ui/Pressable";
import { resolveText, text } from "../../ui/text";
import type { PinnedState, Text } from "../../ui/props";
import type { Criterion } from "../api";

// ---------------------------------------------------------------------------------------------------------------------
// Labels (browse_strings.dart:122-161)
// ---------------------------------------------------------------------------------------------------------------------

/** BrowseStrings.criterionLabel: the field's name; an id the table does not know reads as the id with spaces. */
export function criterionLabelOf(id: string): Text | string {
  switch (id) {
    case "title": return text("browseCritTitle");
    case "name": return text("browseCritName");
    case "rating100": return text("browseCritRating");
    case "organized": return text("browseCritOrganized");
    case "has_markers": return text("browseCritHasMarkers");
    case "resolution": return text("browseCritResolution");
    case "average_resolution": return text("browseCritAverageResolution");
    case "duration": return text("browseCritDuration");
    case "tags": return text("browseCritTags");
    case "scene_tags": return text("browseCritSceneTags");
    case "performers": return text("browseCritPerformers");
    case "studios": return text("browseCritStudios");
    case "groups": return text("browseCritGroups");
    case "galleries": return text("browseCritGalleries");
    case "scenes": return text("browseCritScenes");
    case "date": return text("browseCritDate");
    case "created_at": return text("browseCritCreated");
    case "play_count": return text("browseCritPlayCount");
    case "o_counter": return text("browseCritOCounter");
    case "interactive": return text("browseCritInteractive");
    case "performer_favorite": return text("browseCritPerformerFavorite");
    case "orientation": return text("browseCritOrientation");
    case "has_chapters": return text("browseCritHasChapters");
    case "image_count": return text("browseCritImageCount");
    case "favorite": case "filter_favorites": return text("browseCritFavorite");
    case "gender": return text("browseCritGender");
    case "scene_count": return text("browseCritSceneCount");
    case "age": return text("browseCritAge");
    case "country": return text("browseCritCountry");
    case "parents": return text("browseCritParents");
    case "children": return text("browseCritChildren");
    case "child_count": return text("browseCritChildCount");
    case "resume_time": return text("browseCritResumeTime");
    default: return id.split("_").join(" ");
  }
}

/** A Text or a plain string as the shown string. */
export function shownText(t: Text | string): string {
  return typeof t === "string" ? t : resolveText(t);
}

// ---------------------------------------------------------------------------------------------------------------------
// Chips
// ---------------------------------------------------------------------------------------------------------------------

/** Gallery-only pins of a chip (the prototype's is-hover / is-focus / is-pressed pictures). */
export interface ChipPins {
  readonly pin?: PinnedState;
}

/** C-F64: bookmark, the name or "Saved", arrow. `name` null = plain "Saved". The kit's Chip has no trailing icon, so
 *  the chip is the kit's Pressable with the prototype's classes. */
export function SavedChip(props: { readonly name: string | null; readonly onPress: () => void } & ChipPins): React.ReactElement {
  const { name, onPress, pin } = props;
  const label = name ?? resolveText(text("browseFilterSavedChip"));
  const spoken = name === null ? label : resolveText(text("browseChipSaved", { name }));
  return (
    <Pressable className="ts-chip is-selected ts-ff-chip--saved" componentId="C-F64" labelText={spoken} pin={pin}
      attrs={{ "aria-haspopup": "dialog" }} onPress={() => onPress()}>
      <span className="ts-icon ts-icon--bookmark ts-chip__icon" aria-hidden="true" />
      <span className="ts-chip__label">{label}</span>
      <span className="ts-icon ts-icon--expand-more ts-chip__icon" aria-hidden="true" />
    </Pressable>
  );
}

/** C-F66: search icon, the search text, x. */
export function SearchChip(props: { readonly q: string; readonly onRemove: () => void } & ChipPins): React.ReactElement {
  const { q, onRemove, pin } = props;
  const spoken = text("browseChipSearch", { q });
  return (
    <Chip componentId="C-F66" variant="lit" icon="search" label={q} ariaLabel={spoken} pin={pin}
      removeLabel={text("browseChipRemove", { label: resolveText(spoken) })} onRemove={onRemove} />
  );
}

/** C-F65 input: the criterion, its field label, its value text and whether it opens an editor. */
export interface CriterionChipProps extends ChipPins {
  readonly criterion: Criterion;
  readonly label: Text | string;
  /** The value summary (criterionSummary); "" or null shows the label alone. */
  readonly valueText: string | null;
  /** Opens its editor; absent for a chip with no editor (not pressable). */
  readonly onOpen?: () => void;
  readonly onRemove: () => void;
}

/** C-F65: "{label}: {value}" and x; warning look for an unsupported criterion. */
export function CriterionChip(props: CriterionChipProps): React.ReactElement {
  const { criterion, label, valueText, onOpen, onRemove, pin } = props;
  const name = shownText(label);
  const unsupported = criterion.type === "unsupported";
  const shown = unsupported ? resolveText(text("browseChipUnsupported", { label: name }))
    : valueText !== null && valueText !== "" ? resolveText(text("browseChipLabel", { label: name, value: valueText })) : name;
  const removeLabel = text("browseChipRemove", { label: name });
  if (onOpen !== undefined && !unsupported) {
    return (
      <Chip componentId="C-F65" variant="lit" label={shown} ariaLabel={text("browseFilterEdit", { label: name })} pin={pin}
        removeLabel={removeLabel} onRemove={onRemove} onPress={() => onOpen()} />
    );
  }
  // Not pressable (no editor, fp:254 / 261): a static chip that holds only its x. The kit's static chip widens the x
  // and words it for For you, so the prototype's markup is drawn here with the kit's Pressable for the x.
  return (
    <span className={classes("ts-chip ts-chip--lit", unsupported ? "ts-ff-chip--warning" : "ts-chip--static", pinClass(pin))}
      data-component="C-F65" aria-label={unsupported ? shown : undefined}>
      {unsupported ? <span className="ts-icon ts-icon--error ts-chip__icon" aria-hidden="true" /> : null}
      <span className="ts-chip__label">{shown}</span>
      <Pressable className="ts-chip__remove" labelText={resolveText(removeLabel)} onPress={() => onRemove()}>
        <span className="ts-icon ts-icon--close" aria-hidden="true" />
      </Pressable>
    </span>
  );
}

function pinClass(pin: PinnedState | undefined): string | null {
  return pin === "hover" ? "is-hover" : pin === "focus" ? "is-focus" : pin === "pressed" ? "is-pressed" : null;
}

/** C-F63: one row of chips that scrolls sideways (fp:274-297). `scrolled` pins the prototype's far-end picture. */
export function ChipStrip(props: { readonly children: React.ReactNode; readonly scrolled?: boolean }): React.ReactElement {
  return (
    <div className={classes("ts-chip-row ts-ff-strip", props.scrolled === true && "is-scrolled")} data-component="C-F63">
      <div className="ts-ff-strip__track">{props.children}</div>
    </div>
  );
}
