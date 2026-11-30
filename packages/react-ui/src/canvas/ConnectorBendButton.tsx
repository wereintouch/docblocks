/**
 * The line's bend-point action (the connector toolbar's button): one press
 * adds a waypoint at the route's middle segment's middle — the waypoint's
 * dot then drags the route's corner (the dot's double-click removes the
 * point).
 */
import { useTranslation } from "react-i18next";

import { Button } from "../shared/ui";
import { Waypoints } from "../shared/ui/icons";

function ConnectorBendButton({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation("canvas");
  return (
    <Button
      variant="ghost"
      size="icon"
      data-slot="docblocks/connector-toolbar-bend"
      aria-label={t("connector.bend")}
      title={t("connector.bendTitle")}
      onClick={onPress}
    >
      <Waypoints className="size-4" />
    </Button>
  );
}

export { ConnectorBendButton };
