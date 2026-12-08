import type { WarehouseMeta } from "../data";
import type { FloorPlanSpec, RectangleSpec } from "../lib/floorplan";
import PlanPreview from "./PlanCanvas";
import WarehousePreview from "./WarehousePreview";

export default function WarehouseThumb({
  warehouse,
  base,
  maxHeight,
  compact = false,
}: {
  warehouse: RectangleSpec | FloorPlanSpec;
  base: WarehouseMeta;
  maxHeight: number;
  compact?: boolean;
}) {
  if ("rows" in warehouse)
    return <PlanPreview plan={warehouse} maxHeight={maxHeight} compact={compact} />;
  return <WarehousePreview w={{ ...base, ...warehouse }} maxHeight={maxHeight} compact={compact} />;
}
