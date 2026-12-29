/** The column type's icon (the header's name-line's type mark + the
 * create-menu's entry's mark — the icon set's stand as local SVG). The mapping reads the column's type + the
 * relation's kind / cardinality (the enum's dict / the row's link; the
 * many's stand): the relation's kinds read first (a ref's type stands the
 * plain `text`), then the scalar's type. */
import type { IconComponent } from "../../shared/ui/icons";
import {
  Cable,
  CalendarClock,
  CalendarIcon,
  CircleCheck,
  CircleChevronDown,
  Hash,
  Link,
  ListChecks,
  Star,
  Type,
  User,
} from "../../shared/ui/icons";
import type { ColumnSystem } from "../bridge";
import { ColumnEmailIcon, ColumnPhoneIcon } from "./column-scalar-icons";

function columnTypeIcon(type: string, refKind?: "enum" | "row", refMany?: boolean): IconComponent {
  if (refKind === "enum") return refMany ? ListChecks : CircleChevronDown;
  if (refKind === "row") return Cable;
  if (type === "integer" || type === "numeric") return Hash;
  if (type === "boolean") return CircleCheck;
  if (type === "date") return CalendarIcon;
  if (type === "timestamptz") return CalendarClock;
  if (type === "user") return User;
  if (type === "rating") return Star;
  if (type === "url") return Link;
  if (type === "email") return ColumnEmailIcon;
  if (type === "phone") return ColumnPhoneIcon;
  return Type;
}

/** The system role's icon (the header's mark for the role the schema does
 *  not carry — the create menu's item): the id stands the text column's
 *  mark, the instants the datetime's. */
function systemColumnIcon(role: ColumnSystem): IconComponent {
  return columnTypeIcon(role === "id" ? "text" : "timestamptz");
}

export { columnTypeIcon, systemColumnIcon };
