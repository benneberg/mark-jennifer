export type ProviderId = 'groq' | 'openrouter' | 'openai' | 'mock';
export type LanguagePref = 'auto' | 'sv' | 'en' | 'bilingual';
export type ThemeMode = 'light' | 'dark';
export type ResponseMode = 'direct' | 'team';
export type MessageRole = 'user' | 'jennifer' | 'expert' | 'system';
export type MessageStatus = 'complete' | 'streaming' | 'stopped' | 'error';
export type LibraryItemType = 'copy' | 'campaign' | 'research' | 'visual-brief' | 'note';
export type ActivePanel =
  | 'settings'
  | 'library'
  | 'experts'
  | 'guardrails'
  | 'chats'
  | 'profile'
  | null;

export type WorkspaceView = 'chat' | 'campaigns' | 'modules' | 'info';

export interface Expert {
  id: string;
  name: string;
  role: string;
  systemPrompt: string;
  temperature?: number;
  enabled: boolean;
  tags: string[];
  isSeed?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GuardrailsEditable {
  essence: string;
  materials: string[];
  colourAndLight: string[];
  people: string;
  cinema: string;
  emotion: string;
  avoid: string[];
  extraNotes?: string;
}

export interface GuardrailsSnapshot {
  snapshot: GuardrailsEditable;
  savedAt: string;
}

export interface Guardrails {
  id: 'default';
  version: number;
  editable: GuardrailsEditable;
  honestyRule: string;
  editedBy?: string;
  updatedAt: string;
  history?: GuardrailsSnapshot[];
}

export interface AppSettings {
  provider: ProviderId;
  model: string;
  temperature: number;
  language: LanguagePref;
  machinePrompt: string;
  theme: ThemeMode;
  rememberKey: boolean;
  strictMode: boolean;
  debug: boolean;
  responseMode?: ResponseMode;
}

export interface SessionFacts {
  constraints?: string[];
  audience?: string[];
  budget?: string;
  awards?: string[];
  channels?: string[];
  focus?: string;
  referencePhoto?: string;
  notes?: string[];
}

export interface Chat {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  sessionFacts?: SessionFacts;
}

export interface DeliverableEditProposal {
  id: string;
  packageId: string;
  deliverableId: string;
  deliverableTitle: string;
  instruction: string;
  beforeMarkdown: string;
  afterMarkdown: string;
  afterStructured: unknown;
  afterLintIssues: HonestyLintIssue[];
  afterRepaired: boolean;
  status: 'pending' | 'applied' | 'dismissed';
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  role: MessageRole;
  expertName?: string;
  kind?: 'text' | 'plan' | 'edit_proposal';
  planId?: string;
  editProposal?: DeliverableEditProposal;
  content: string;
  timestamp: string;
  status?: MessageStatus;
  savedToLibrary?: boolean;
  turnId?: string;
  handoffText?: string;
  delegatedExperts?: string[];
  errorData?: {
    code: AIErrorCode;
    provider: ProviderId;
    status?: number;
    retryAfterMs?: number;
    modelId?: string;
    lastUserMessage?: string;
  };
}

export interface LibraryItem {
  id: string;
  title: string;
  content: string;
  type: LibraryItemType;
  tags: string[];
  sourceChatId?: string;
  sourceMessageId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ModelInfo {
  id: string;
  name: string;
  contextWindow?: number;
  free?: boolean;
  supportsTools?: boolean;
  providerNotes?: string;
  approxRpm?: number;
  approxRpd?: number;
  bestFor?: string[];
}

export interface ChatCompletionMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatResult {
  content: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  model: string;
  finishReason?: string;
}

export type AIErrorCode =
  | 'KEY_MISSING'
  | 'KEY_UNREADABLE'
  | 'AUTH_INVALID'
  | 'RATE_LIMIT'
  | 'QUOTA_EXCEEDED'
  | 'MODEL_NOT_FOUND'
  | 'MODEL_UNSUPPORTED'
  | 'CONTEXT_TOO_LONG'
  | 'NETWORK'
  | 'TIMEOUT'
  | 'PROVIDER_ERROR'
  | 'PARSE_ERROR'
  | 'VALIDATION_ERROR'
  | 'UNKNOWN';

export interface ToastItem {
  id: string;
  message: string;
  variant?: 'info' | 'success' | 'danger';
}

export interface DebugEntry {
  id: string;
  timestamp: string;
  type: 'turn' | 'error' | 'parse_warn';
  summary: string;
  callCount?: number;
  durationMs?: number;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  details?: unknown;
}

export interface BusinessProfile {
  businessName: string;
  owners: string[];
  location: string;
  tagline: string;
  website: string;
  bookingUrl?: string;
  timezone?: string;
  accommodation: string;
  unitCapacityGuests: number;
  defaultRatePerPersonNightSek: number;
  offerings: string[];
  extras: string[];
  verifiedPress: string[];
  voice: string;
  defaultChannels: string[];
  defaultOffer?: string;
  budgetDefaults?: string[];
  seasonKeywords?: string[];
  doNotMention?: string[];
  updatedAt: string;
}

export type CampaignDeliverableKind =
  | 'social'
  | 'email'
  | 'ad'
  | 'calendar'
  | 'video'
  | 'landing'
  | 'research'
  | 'image_prompts';

export type StepStatus = 'pending' | 'running' | 'ready' | 'failed';
export type PackageStatus =
  | 'generating'
  | 'ready'
  | 'partial'
  | 'failed'
  | 'draft'
  | 'delivered';

export type HonestyLintCode =
  | 'INVENTED_STRUCTURE'
  | 'WEATHER_GUARANTEE'
  | 'UNSUPPLIED_PRICE_OR_DISCOUNT'
  | 'UNVERIFIED_CLAIM'
  | 'SUPERLATIVE'
  | 'PERSONAL_DETAIL'
  | 'UNSUPPLIED_CAPACITY'
  | 'INVENTED_DEADLINE';

export interface HonestyLintIssue {
  code: HonestyLintCode;
  severity: 'error' | 'warning';
  message: string;
  snippet?: string;
}

export type AdFormatId =
  | 'tiktok_9x16'
  | 'ig_feed_4x5'
  | 'ig_square_1x1'
  | 'ig_story_9x16'
  | 'fb_feed_4x5'
  | 'fb_link_1_91x1';

export type EmailAudience =
  | 'past_guests'
  | 'warm_inquiries'
  | 'b2b_partners'
  | 'opted_in_list';

export interface DeliverableSpec {
  id: string;
  kind: CampaignDeliverableKind;
  enabled: boolean;
  count?: number;
  audience?: EmailAudience;
  formats?: AdFormatId[];
  note?: string;
}

export interface CampaignPlan {
  id: string;
  title: string;
  summary: string;
  specs: DeliverableSpec[];
  publishWindow: {
    startDate: string;
    endDate: string;
    timezone: string;
  };
  status: 'proposed' | 'confirmed' | 'generating' | 'done';
  createdAt: string;
}

export interface CampaignIntake {
  goal: string;
  audiences: string[];
  language: LanguagePref;
  channels: string[];
  deliverables: CampaignDeliverableKind[];
  specs?: DeliverableSpec[];
  dateWindow: string;
  startDate?: string;
  endDate?: string;
  maxPostsPerWeek?: number;
  budgetSek?: number | null;
  openNights?: number;
  openNightsOrCapacity: string;
  coreOffer: string;
  priceAnchor?: string;
  budgetCeiling: string;
  hoursPerWeek: string;
  referencePhoto?: string;
  notes?: string;
}

export interface CampaignChecklistTask {
  id: string;
  phase: string;
  text: string;
  owner?: string;
  done: boolean;
}

export interface CampaignStrategyPhase {
  title: string;
  timing: string;
  tasks: string[];
}

export interface CampaignStrategy {
  headline: string;
  positioning: string;
  primaryOffer?: string;
  primaryCta?: string;
  messagePillars?: string[];
  keyDates?: string[];
  forbiddenClaims?: string[];
  rankedChannels: Array<{
    channel: string;
    priority: number;
    rationale: string;
  }>;
  phases: CampaignStrategyPhase[];
  assumptions: string[];
  risks: string[];
  stopSpendThreshold: string;
}

export interface CampaignCalendarItem {
  date: string;
  channel: string;
  item: string;
  notes: string;
  cta?: string;
}

export interface DeliverableComment {
  id: string;
  text: string;
  createdAt: string;
  resolved?: boolean;
  author: 'owner';
}

export type DeliverableReviewStatus = 'draft' | 'changes_requested' | 'approved';

export interface CampaignDeliverableRevision {
  markdown: string;
  structured: unknown;
  lintIssues: HonestyLintIssue[];
  createdAt: string;
}

export interface CampaignDeliverable {
  id: string;
  specId?: string;
  kind: CampaignDeliverableKind;
  title: string;
  audience?: EmailAudience;
  markdown: string;
  structured: unknown;
  lintIssues: HonestyLintIssue[];
  repaired: boolean;
  status: DeliverableReviewStatus;
  comments?: DeliverableComment[];
  step?: StepStatus;
  error?: { code: string; message: string };
  attempts?: number;
  overrideReason?: string;
  outreachConfirmed?: boolean;
  outreachConfirmedAt?: string;
  history?: CampaignDeliverableRevision[];
  createdAt: string;
}

export interface CampaignRunStepLog {
  step: 'strategy' | CampaignDeliverableKind;
  model: string;
  attempts: number;
  firstPassValid: boolean;
  lintCodes: string[];
  durationMs: number;
  promptTokens?: number;
  completionTokens?: number;
  status: 'ready' | 'failed';
  error?: string;
}

export type ImageAssetSource = 'owner_photo' | 'logo' | 'ai_generated' | 'stock';

export interface ImageAsset {
  id: string;
  packageId?: string;
  name: string;
  source: ImageAssetSource;
  mime: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  blob: Blob;
  altText?: string;
  createdAt: string;
}

export interface TextLayer {
  id: string;
  text: string;
  lang: 'sv' | 'en';
  source?: { variantIndex: number; field: 'headline' | 'cta' | 'primary' | 'custom' };
  fontFamily: 'sans' | 'serif' | 'display';
  fontSize: number;
  fontWeight: 400 | 600 | 700;
  color: string;
  align: 'left' | 'center' | 'right';
  x: number;
  y: number;
  maxWidth: number;
  shadow?: boolean;
  backgroundScrim?: { color: string; opacity: number };
}

export interface LogoOverlay {
  assetId: string;
  x: number;
  y: number;
  widthPct: number;
  opacity: number;
}

export interface CreativeSpec {
  id: string;
  packageId: string;
  adDeliverableId: string;
  variantIndex: number;
  format: AdFormatId;
  assetId?: string;
  crop: { x: number; y: number; w: number; h: number };
  fitMode?: 'fill' | 'fit';
  logoOverlay?: LogoOverlay;
  textLayers: TextLayer[];
  overlayScrimOpacity?: number;
  lintIssues: HonestyLintIssue[];
  updatedAt: string;
}

export interface ImagePromptItem {
  purpose: 'ad' | 'email_header' | 'landing_hero' | 'other';
  forVariantIndex?: number;
  aspect: AdFormatId | '16:9' | '1:1';
  promptEn: string;
  promptSv?: string;
  negativePromptEn?: string;
  referenceRequired: boolean;
  honestyNote: string;
}

export interface CampaignPackage {
  id: string;
  name: string;
  status: PackageStatus;
  intake: CampaignIntake;
  plan?: CampaignPlan;
  strategy: CampaignStrategy;
  checklist: CampaignChecklistTask[];
  deliverables: CampaignDeliverable[];
  creatives?: CreativeSpec[];
  lintSummary: {
    passed: boolean;
    errorCount: number;
    warningCount: number;
  };
  runLog?: CampaignRunStepLog[];
  sourceChatId?: string;
  parentPackageId?: string;
  revisionOf?: number;
  relation?: 'revision' | 'new_related';
  createdAt: string;
  updatedAt: string;
}

export interface ExportPackage {
  schemaVersion: 1;
  exportedAt: string;
  app: {
    name: string;
    version: string;
  };
  experts: Expert[];
  guardrails: Guardrails;
  library: LibraryItem[];
  settings: Omit<AppSettings, 'rememberKey'>;
  businessProfile?: BusinessProfile;
  packages?: CampaignPackage[];
  chats?: Array<{
    chat: Chat;
    messages: ChatMessage[];
  }>;
}

export type OnboardingActionId =
  | 'demo_mode'
  | 'open_settings'
  | 'open_profile'
  | 'open_guardrails'
  | 'open_winter_wizard'
  | 'open_info'
  | 'focus_chat';

export type OnboardingIconId = 'sparkles' | 'shield' | 'message' | 'layers' | 'package';

export interface OnboardingStep {
  id: string;
  title: string;
  kicker: string;
  explanation: string;
  nextAction: string;
  highlights: string[];
  icon: OnboardingIconId;
  actionButton?: {
    label: string;
    action: OnboardingActionId;
  };
}

export interface OnboardingState {
  version: number;
  status: 'pending' | 'completed' | 'skipped';
  lastStepIndex: number;
  updatedAt: string;
}

export type InfoTabId = 'overview' | 'manual' | 'faq';

export interface InfoOverviewCard {
  id: string;
  title: string;
  summary: string;
  points: string[];
}

export interface InfoWorkflowStep {
  step: string;
  title: string;
  detail: string;
}

export interface InfoOverviewData {
  headline: string;
  subheadline: string;
  whatItIs: string;
  problemItSolves: string;
  targetUsers: string[];
  howItWorks: InfoWorkflowStep[];
  whyValuable: InfoOverviewCard[];
}

export type ManualVisualId =
  | 'workspace_map'
  | 'ai_privacy'
  | 'brand_dna_gate'
  | 'plan_card_flow'
  | 'creative_canvas'
  | 'outreach_wordpress'
  | 'zip_package_tree'
  | 'followup_lineage';

export interface ManualSection {
  id: string;
  title: string;
  summary: string;
  visualId: ManualVisualId;
  steps: string[];
  examples: Array<{ label: string; promptOrValue: string; outcome: string }>;
  bestPractices: string[];
  tips: string[];
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface FaqCategory {
  id: string;
  title: string;
  description: string;
  items: FaqItem[];
}

