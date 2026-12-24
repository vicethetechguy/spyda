// OpenCut timeline/snapping/resolve.ts and graph-editor/easing-presets.ts.
// Local types use seconds in place of the desktop media clock. See public/animator-notices.txt.
type MediaTime = number
type SnapPoint = { time: number }
type SnapResult = { snappedTime: number, snapPoint: SnapPoint | null, snapDistance: number }
type NormalizedCubicBezier = [number, number, number, number]

export function resolveTimelineSnap({
	targetTime,
	snapPoints,
	maxSnapDistance,
}: {
	targetTime: MediaTime;
	snapPoints: SnapPoint[];
	maxSnapDistance: number;
}): SnapResult {
	let closestSnapPoint: SnapPoint | null = null;
	let closestDistance = Infinity;

	for (const snapPoint of snapPoints) {
		const distance = Math.abs(targetTime - snapPoint.time);
		if (distance <= maxSnapDistance && distance < closestDistance) {
			closestDistance = distance;
			closestSnapPoint = snapPoint;
		}
	}

	return {
		snappedTime: closestSnapPoint ? closestSnapPoint.time : targetTime,
		snapPoint: closestSnapPoint,
		snapDistance: closestDistance,
	};
}

export const PRESET_MATCH_TOLERANCE = 0.02;

export interface EasingPreset {
	id: string;
	label: string;
	value: NormalizedCubicBezier;
	isCustom?: boolean;
}

export const BUILTIN_PRESETS: EasingPreset[] = [
	{ id: "smooth", label: "Smooth", value: [0.25, 0.1, 0.25, 1] },
	{ id: "ease-out", label: "Ease out", value: [0, 0, 0.2, 1] },
	{ id: "ease-in", label: "Ease in", value: [0.8, 0, 1, 1] },
	{ id: "ease-in-out", label: "In out", value: [0.4, 0, 0.2, 1] },
	{ id: "pop", label: "Pop", value: [0.175, 0.885, 0.32, 1.275] },
	{ id: "linear", label: "Linear", value: [0, 0, 1, 1] },
];
