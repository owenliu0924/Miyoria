// The lifecycle lines around each run: `system:boot` when the `facts` module starts and
// `system:shutdown` when the core goes down in order. A run that was killed has no shutdown line.

/** Source of the lifecycle lines. */
export const LIFECYCLE_SOURCE = "core.lifecycle";

export const BOOT_KEY = "system:boot";
export const SHUTDOWN_KEY = "system:shutdown";
