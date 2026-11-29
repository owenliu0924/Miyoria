// @miyoria/plugin-host/ext-host: the extension host (module `extensions`).
//
// Extensions are separate processes described by `miyoria.extension.toml`. Each one runs as its
// own supervisor module `ext.<id>` and talks JSON-RPC 2.0 over stdio with `Content-Length`
// framing (`docs/protocols/extension-rpc.md`). The host proxies what an extension registers
// into the shared registries: tools as gated capabilities into the `ActuatorRegistry`
// (`ext.<id>.<wire>`, offered to the model under their old registry names; a game adapter's raw
// `game_<id>_*` tools into the gated registry instead), commands into the
// `CommandRegistry`, prompt contributors into `PromptContributors`, and forwards bus events it
// is allowed to see. Its own alarms (`schedule.*`) fire as `schedule.fire`. Where the process
// runs is the `ExtensionLauncher`'s choice (`ExtensionLauncherKey`; this machine without one).
//
// The app calls `discover(config, baseDir)` before starting the supervisor and registers every
// returned module; the `cli` functions back the `miyoria ext` subcommands.

export {
  ExtensionCliError,
  type ExtensionListing,
  type Installed,
  install,
  isGitSource,
  isValid,
  list,
  type NewOptions,
  newExtension,
  type Validation,
  validate,
} from "./cli.js";
export {
  DEFAULT_HOST_GAME_ADAPTERS,
  defaultRunIn,
  type ExtensionSettings,
  ExtensionsSectionSchema,
  extensionSettings,
  grantedPermissions,
  HOST_CONFIG_SECTION,
  type HostConfig,
  HostConfigSchema,
  hostConfigFromConfig,
  type PermissionOverride,
  PermissionOverrideSchema,
  type RunIn,
  resolvedDirs,
  runPlacement,
  runtimeCommand,
  type ToolSetting,
} from "./config.js";
export {
  BASE_ENV,
  CORE_SECRET_PREFIXES,
  type ExtensionEnv,
  type ExtensionEnvReport,
  extensionEnv,
  extensionEnvReport,
  extensionSecrets,
  isCoreSecret,
  looksLikeSecret,
} from "./env.js";
export {
  OPEN_EVENT_NAMESPACES,
  type Publisher,
  type ResolvedPublish,
  reservedBy,
  resolvePublish,
  wireEnvelope,
} from "./events.js";
export {
  EXTENSIONS_MODULE_ID,
  ExtensionModule,
  ExtensionProcessError,
  type ExtensionSpec,
  ExtensionStartError,
  extensionModuleId,
  gameToolAllowed,
  HOST_VERSION,
  protocolMismatch,
  specEnv,
} from "./extension.js";
export {
  type CatalogEntry,
  type CatalogHttpToolDir,
  type CatalogMcpServer,
  type DiscoveredModule,
  type Discovery,
  discover,
  EXAMPLE_DIRS,
  ExtensionCatalog,
  ExtensionCatalogKey,
  ExtensionsModule,
  findExtensionDirs,
  HTTP_TOOLS_DIR,
  type SkippedExtension,
} from "./host.js";
export {
  type ChildLike,
  type ExtensionLauncher,
  ExtensionLauncherKey,
  LaunchError,
  type LaunchSpec,
  localLauncher,
  resolveProgram,
} from "./launch.js";
export {
  type ConfigSection,
  type EnvSpec,
  ExtensionManifest,
  GAME_ADAPTER_KIND,
  KNOWN_KINDS,
  MANIFEST_FILE,
  ManifestError,
  type ManifestErrorKind,
  ManifestParseError,
  type McpServerSpec,
  type Permissions,
  PermissionsSchema,
  type Placement,
  type Runtime,
  runsOnCore,
  validEnvPattern,
  validGameId,
  validId,
  validPattern,
  validTopic,
} from "./manifest.js";
export {
  CommandSpecSchema,
  type Contributions,
  ContributionsSchema,
  type ExecutorDecl,
  ExecutorDeclSchema,
  type ExtensionInfo,
  type HostInfo,
  type InitializeParams,
  type InitializeResult,
  InitializeResultSchema,
  PROTOCOL_VERSION,
  registryToolName,
  type ToolDecl,
  ToolDeclSchema,
  validToolName,
} from "./protocol.js";
export {
  ExtensionCallError,
  execContextJson,
  invokeCommand,
  ProxyPrompt,
  ProxyTool,
  toolContextJson,
  toolResultText,
} from "./proxy.js";
export {
  CANCEL_METHOD,
  CLOSED,
  CONFLICT,
  encodeFrame,
  FrameDecoder,
  FrameError,
  INTERNAL_ERROR,
  INVALID_PARAMS,
  INVALID_REQUEST,
  MAX_FRAME,
  METHOD_NOT_FOUND,
  PARSE_ERROR,
  PERMISSION_DENIED,
  Peer,
  RpcError,
  type RpcHandler,
  TIMEOUT,
  UNAVAILABLE,
} from "./rpc.js";
export {
  inExtDir,
  type Placement as SandboxPlacement,
  type SandboxLauncher,
  type SandboxLauncherOptions,
  type SandboxPlan,
  sandboxArgv,
  sandboxEnv,
  sandboxLauncher,
  sandboxNetwork,
  sandboxPlan,
} from "./sandbox-launch.js";
export {
  ExtensionSchedules,
  MAX_SCHEDULE_PAYLOAD,
  MAX_SCHEDULES,
  nextDaily,
  type SchedulesOptions,
} from "./schedules.js";
export { ProfileIdKey } from "./services.js";
export {
  callFailureCode,
  ProxyExecutor,
  type ProxyExecutorOptions,
  TaskCallError,
  TaskExecutorRegistry,
} from "./tasks.js";
export { SKIP_DIRS, type Snapshot, sameSnapshot, snapshot, watchRoots } from "./watch.js";
