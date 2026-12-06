import type {
  FaqCategory,
  InfoOverviewData,
  ManualSection,
  OnboardingStep,
} from '../types';

export function buildOnboardingSteps(businessName: string): OnboardingStep[] {
  const brand = businessName.trim() || 'your studio';
  return [
    {
      id: 'welcome-setup',
      title: `Welcome to ${brand} Studio`,
      kicker: 'Private browser workspace',
      explanation:
        'Plan campaigns, draft bilingual SV/EN copy, edit ad visuals, and bundle verified marketing ZIPs directly in your browser without sending your library or API keys to an intermediary server.',
      nextAction:
        'Start immediately with built-in Demo Mode (no key required) or add a Groq, OpenRouter, or OpenAI key in Settings.',
      highlights: [
        'Works offline with Demo Mode for instant testing',
        'Supports Groq, OpenRouter free tiers, and OpenAI BYOK',
        'Encrypted browser-local storage for keys and drafts',
      ],
      icon: 'sparkles',
      actionButton: {
        label: 'Activate Demo Mode now',
        action: 'demo_mode',
      },
    },
    {
      id: 'brand-dna',
      title: 'Ground every output in Brand DNA',
      kicker: 'Truthfulness before creativity',
      explanation:
        'Your Business Profile and Brand DNA Guardrails store real accommodation facts, guest capacity, nightly rates, verified press, tone rules, and forbidden claims so drafts never invent cabins, discounts, or weather promises.',
      nextAction:
        'Check your Business Profile and Brand DNA rules whenever rates, offerings, or seasonal focus change.',
      highlights: [
        'Honesty Lint scans every deliverable before approval',
        'Separates hard business facts from seasonal campaign notes',
        'Blocks unverified claims, fake urgency, and weather guarantees',
      ],
      icon: 'shield',
      actionButton: {
        label: 'Review Business Profile',
        action: 'open_profile',
      },
    },
    {
      id: 'chat-to-plan',
      title: 'Turn plain chat into a Plan Card',
      kicker: 'Confirm scope before generating',
      explanation:
        'Describe your goal in Chat—such as filling open winter nights for families or launching an autumn partner push—and Jennifer proposes an interactive Plan Card with channels, counts, and publishing dates.',
      nextAction:
        'Tweak channels, counts, or dates inline on the Plan Card (or in the Wizard) before clicking Confirm & Build.',
      highlights: [
        'Instant Swedish, English, or bilingual SV + EN briefs',
        'Add multiple email audiences or ad formats per campaign',
        'Edit plans conversationally before spending model tokens',
      ],
      icon: 'message',
      actionButton: {
        label: 'Preview Winter Package Wizard',
        action: 'open_winter_wizard',
      },
    },
    {
      id: 'review-creatives',
      title: 'Edit visuals, emails & WordPress blocks',
      kicker: 'Human-reviewed deliverables',
      explanation:
        'Inspect each deliverable in Campaigns: leave inline review comments, pair uploaded real photos with text and logo overlays in the Ad Creative Editor, confirm guest consent on plain emails, and copy Gutenberg WordPress landing blocks.',
      nextAction:
        'Upload your real photos (stripped of EXIF metadata on import) and mark reviewed items Approved.',
      highlights: [
        'One uploaded photo per ad creative with format safe zones',
        'Optional PNG/JPEG logo overlay positioning & opacity',
        'Plain-text outreach emails with mandatory consent confirmation',
      ],
      icon: 'layers',
    },
    {
      id: 'export-followups',
      title: 'Export verified ZIPs & run revisions',
      kicker: 'Ready-to-publish campaign handoff',
      explanation:
        'Once items pass Honesty Lint and approval, export a clean ZIP with calendar (.ics), ad JPEGs, plain-text emails, WordPress Gutenberg markup, and manifest lineage—or ask Jennifer to revise any section afterward.',
      nextAction:
        'Click Get Started to begin your first campaign, or open the Guide tab anytime from the top bar.',
      highlights: [
        'Strict Approved-Only ZIP export or Draft preview export',
        'Natural follow-up edits in Chat with before/after diff cards',
        'Parent-child revision lineage across seasonal campaigns',
      ],
      icon: 'package',
      actionButton: {
        label: 'Open full Guide & Manual',
        action: 'open_info',
      },
    },
  ];
}

export function buildInfoOverview(businessName: string): InfoOverviewData {
  const brand = businessName.trim() || 'your hospitality brand';
  return {
    headline: `Honest, brand-grounded campaign production for ${brand}`,
    subheadline:
      'A local-first AI marketing workspace combining conversational strategy, deterministic truthfulness checks, visual ad rendering, and one-click export packages.',
    whatItIs:
      'A self-contained browser studio built around Jennifer (your lead strategist) and specialist AI marketing roles. It bridges the gap between unstructured AI chat and finished campaign folders containing social copy, ad JPEGs, consent-checked plain emails, WordPress Gutenberg landing pages, video prompts, and publishing calendars.',
    problemItSolves:
      'Generic AI prompts hallucinate rooms, invent discounts, promise sunny weather, omit consent disclaimers, and scatter copy across endless chat threads. This studio anchors every generation in verified business facts, flags risky claims automatically, and packages approved assets into repeatable campaign folders.',
    targetUsers: [
      'Small hospitality owners & boutique glamping/cabin operators managing bookings hands-on',
      'Solo or two-person marketing teams needing bilingual Swedish + English output without an agency retainer',
      'Privacy-conscious founders who want BYOK (Bring Your Own Key) control or offline Demo testing without SaaS lock-in',
      'WordPress & Meta/TikTok operators who want clean Gutenberg blocks, .ics calendars, and pre-sized ad JPEGs ready to publish',
    ],
    howItWorks: [
      {
        step: '01',
        title: 'Ground facts & connect AI',
        detail:
          'Verify your Business Profile and Brand DNA guardrails, then pick Demo Mode or paste your Groq, OpenRouter, or OpenAI key.',
      },
      {
        step: '02',
        title: 'Propose & tune a Plan Card',
        detail:
          'Tell Jennifer your booking goal in Chat or launch a preset. Adjust deliverable counts, audiences, ad sizes, and dates inline.',
      },
      {
        step: '03',
        title: 'Review, comment & compose visuals',
        detail:
          'Inspect generated deliverables in Campaigns, leave revision notes, build ad JPEGs with real photos + logo overlays, and confirm email outreach consent.',
      },
      {
        step: '04',
        title: 'Export verified ZIP & iterate',
        detail:
          'Download your verified ZIP bundle (ads, emails, Gutenberg HTML, .ics calendar, manifest) or ask Jennifer for targeted follow-up edits.',
      },
    ],
    whyValuable: [
      {
        id: 'honesty-first',
        title: 'Truthfulness over hype',
        summary: 'Deterministic Honesty Lint verifies every draft against your declared inventory.',
        points: [
          'Detects unverified superlatives, invented structures, weather guarantees, and unauthorized discounts.',
          'Auto-repair pass attempts to fix flagged lines before showing you the deliverable.',
        ],
      },
      {
        id: 'structured-handoff',
        title: 'Finished campaign folders, not walls of text',
        summary: 'Every approved package compiles into a clean ZIP ready for WordPress, email tools, and ad managers.',
        points: [
          'Includes publishing-calendar.ics, plain-text emails, WordPress Gutenberg blocks, rendered JPEGs, and manifest.json.',
          'Separates Approved-Only verified export from Draft Preview export.',
        ],
      },
      {
        id: 'local-privacy',
        title: 'Local-first privacy & zero middleware',
        summary: 'Your chats, photos, business rates, and keys never pass through a third-party app backend.',
        points: [
          'API keys stay AES-GCM encrypted in your browser when "Remember key" is enabled.',
          'EXIF GPS and camera metadata are automatically stripped from uploaded photos on import.',
        ],
      },
    ],
  };
}

export function buildManualSections(businessName: string): ManualSection[] {
  const brand = businessName.trim() || 'Your Studio';
  return [
    {
      id: 'workspace-navigation',
      title: '1. Workspace Layout & Core Views',
      summary:
        'Understand how Chat, Campaigns, Modules, right-hand Drawers, and the Guide view fit together so you never lose work.',
      visualId: 'workspace_map',
      steps: [
        'Use Chat for open strategy conversations, brainstorming, Plan Card creation, and fast follow-up revisions.',
        'Switch to Campaigns to inspect full campaign packages, review checklists, comment on deliverables, edit ad visuals, and export ZIP files.',
        'Open Modules when you only want a standalone tool (a single copy block, email, or quick research brief) without generating a full package.',
        'Use the top-right Drawers (Brand DNA, Library, Settings, Business Profile, Chats) alongside any view; pin a drawer on wide desktop screens for side-by-side reference.',
      ],
      examples: [
        {
          label: 'Quick workspace jump',
          promptOrValue: 'Press Cmd/Ctrl + K anywhere',
          outcome: 'Focuses the Chat composer immediately; Press Cmd/Ctrl + Shift + L to toggle your saved Content Library.',
        },
      ],
      bestPractices: [
        'Save reusable hooks, verified press quotes, or favorite prompts to the Content Library so future campaigns stay consistent.',
      ],
      tips: [
        'All state lives in IndexedDB inside your browser. Use Settings -> Export / Import to move workspaces between devices.',
      ],
    },
    {
      id: 'ai-setup-modes',
      title: '2. Connecting AI Providers & Demo Mode',
      summary:
        'Choose between offline Demo Mode for safe exploration or live LLM providers (Groq, OpenRouter, OpenAI) with your own key.',
      visualId: 'ai_privacy',
      steps: [
        'Open Settings from the top bar.',
        'Pick Demo to test every feature offline without an API key, or choose Groq, OpenRouter, or OpenAI.',
        'Paste your API key and click "Validate & load models" to verify connectivity and fetch available models.',
        'Choose Direct (Fast) response mode for lower token usage and faster streaming, or Team (Multi-step) when you want Jennifer to consult specialist experts first.',
      ],
      examples: [
        {
          label: 'Recommended free/fast starting setup',
          promptOrValue: 'Provider: Groq · Model: llama-3.3-70b-versatile · Mode: Direct (Fast)',
          outcome: 'High-speed streaming and reliable JSON structured generation for full campaign packages.',
        },
      ],
      bestPractices: [
        'Leave "Remember key on this device" checked only on personal hardware; uncheck it on shared computers for session-only memory.',
      ],
      tips: [
        'If a model hits a rate limit, use the Switch Model quick action or refresh the model list in Settings.',
      ],
    },
    {
      id: 'brand-dna-profile',
      title: '3. Business Profile & Brand DNA Guardrails',
      summary:
        'Your Business Profile holds hard facts; Brand DNA Guardrails enforce visual style, voice, and Honesty Lint boundaries.',
      visualId: 'brand_dna_gate',
      steps: [
        `Open Business Profile from Chat sub-bar or Settings -> Studio Configuration to verify ${brand}'s capacity, nightly rate, offerings, booking URL, and verified press list.`,
        'Open Brand DNA Guardrails from the top bar to tune essence, materials, light/cinema guidance, and explicit "Avoid" phrases.',
        'Review Honesty Lint warnings inside any generated deliverable—errors block Verified export until resolved or explicitly overridden with a documented reason.',
      ],
      examples: [
        {
          label: 'Adding a new offering safely',
          promptOrValue: 'Business Profile -> Offerings: "Wood-fired sauna session (2 hrs)"',
          outcome: 'Jennifer and Campaign deliverables may now reference the sauna accurately without triggering INVENTED_STRUCTURE warnings.',
        },
      ],
      bestPractices: [
        'Keep promotional deadlines, prices, and press mentions strictly factual in your Business Profile—never let prompts invent "limited 50% off" urgency.',
      ],
      tips: [
        'Guardrails keep an automatic snapshot history so you can inspect or restore previous versions after major edits.',
      ],
    },
    {
      id: 'chat-plan-cards',
      title: '4. From Chat Prompt to Campaign Plan Card',
      summary:
        'Avoid wasted generations by reviewing a deterministic Plan Card before building full deliverables.',
      visualId: 'plan_card_flow',
      steps: [
        'Describe your campaign goal in Chat or click "Winter Bookings Package" / "Custom Campaign" to open the guided Wizard.',
        'Review the proposed Plan Card: verify language (SV, EN, or Bilingual), publish window dates, deliverables, email audiences, and ad formats.',
        'Adjust items inline by clicking controls on the card or typing natural commands like "add B2B partner email" or "extend to January 31".',
        'Click "Confirm & Build Package" to run strategy + deliverable generation with live step progress.',
      ],
      examples: [
        {
          label: 'Natural-language plan request',
          promptOrValue: 'Build a bilingual January family campaign with 4 social posts, 2 email sequences (past guests & inquiries), and 4x5 Instagram ads.',
          outcome: 'Creates a draft Plan Card pre-populated with social (4), dual email audiences, and ig_feed_4x5 ads ready to confirm.',
        },
      ],
      bestPractices: [
        'Start with 3–5 focused deliverables for a seasonal push rather than checking every option; you can always ask for additional items later.',
      ],
      tips: [
        'Clicking "Open full editor" on a Plan Card loads all values into the Wizard for fine-grained budget and constraint control.',
      ],
    },
    {
      id: 'photo-library-creatives',
      title: '5. Photo Library, Logo Overlays & Ad Creative Editor',
      summary:
        'Pair authentic property photography with safe-zone text layers and optional brand logos for Meta and TikTok formats.',
      visualId: 'creative_canvas',
      steps: [
        'In Campaigns -> Ads & Creatives, open the Photo Library and upload high-resolution JPEGs or PNGs (or upload a transparent brand logo tagged as "logo").',
        'Select an Ad Variant and format (e.g., Instagram Feed 4:5, TikTok 9:16, Facebook Link 1.91:1).',
        'Attach one photo per creative, adjust fill/fit crop position, toggle safe-zone guides, and bind headline/CTA text layers with scrim contrast.',
        'Optionally attach your uploaded logo overlay, set position and opacity, then click Export JPEG.',
      ],
      examples: [
        {
          label: 'Clean mobile-safe overlay composition',
          promptOrValue: 'Format: ig_feed_4x5 · Scrim: 35% dark gradient · Logo: 14% width top-right at 85% opacity',
          outcome: 'Exports a crisp 1080×1350 JPEG with legible text inside platform safe zones and zero EXIF GPS data.',
        },
      ],
      bestPractices: [
        'Always verify text placement against the TikTok/Reels bottom and right-edge safe-zone overlays before exporting 9:16 assets.',
      ],
      tips: [
        'Every imported image is automatically re-encoded in-browser via Canvas, stripping camera location/EXIF metadata before storage.',
      ],
    },
    {
      id: 'emails-and-wordpress',
      title: '6. Plain-Text Emails & WordPress Gutenberg Landing Pages',
      summary:
        'Deliver GDPR-conscious outreach drafts and copy-paste WordPress blocks with built-in contrast and HTML safety checks.',
      visualId: 'outreach_wordpress',
      steps: [
        'In Campaigns -> Emails, review Subject/Preview character counters and Bilingual SV/EN body copy, then click Copy Block for your email tool.',
        'Before a package can pass Verified ZIP export, check the Outreach Consent confirmation on each email deliverable confirming recipients opted in.',
        'In Campaigns -> Landing Page, inspect the live Desktop/Mobile sandboxed preview and WCAG contrast badge.',
        'Copy the Gutenberg Blocks markup (recommended) or Custom HTML block directly into the WordPress Block Editor.',
      ],
      examples: [
        {
          label: 'WordPress paste workflow',
          promptOrValue: 'Click "Copy Gutenberg Blocks" -> WordPress Editor -> Paste directly into a blank paragraph',
          outcome: 'WordPress automatically parses <!-- wp:group --> and <!-- wp:heading --> blocks using scoped .ht-landing styles without wpautop mangling.',
        },
      ],
      bestPractices: [
        'Always test the mobile 375px toggle in the Landing preview tab before publishing to WordPress.',
      ],
      tips: [
        'Avoid pasting large base64 images directly into WordPress markup; swap image placeholders for native WordPress Media Library URLs.',
      ],
    },
    {
      id: 'review-export-zip',
      title: '7. Review Workflow & Verified ZIP Export',
      summary:
        'Use deliverable comments, approval states, and gated ZIP bundling to guarantee clean handoffs.',
      visualId: 'zip_package_tree',
      steps: [
        'Review each deliverable and either click Approve or leave a comment explaining what needs adjustment (status switches to Changes Requested).',
        'Click "Regenerate with comments" on any deliverable to revise that item using your exact notes while keeping prior revisions in Undo history.',
        'Once items are approved and free of unresolved Honesty Lint errors, click "Export Verified ZIP" (or use Draft Preview ZIP if you need an early share).',
      ],
      examples: [
        {
          label: 'Targeted deliverable review note',
          promptOrValue: 'Comment on Email 1: "Shorten opening paragraph and emphasize quiet winter walks instead of sauna."',
          outcome: 'Next regeneration uses that exact comment as primary instruction and marks the comment resolved.',
        },
      ],
      bestPractices: [
        'Import publishing-calendar.ics into Google Calendar or Apple Calendar right after exporting so team publishing dates stay locked.',
      ],
      tips: [
        'Every ZIP includes manifest.json recording model lineage, honesty lint status, outreach consent confirmations, and parent package links.',
      ],
    },
    {
      id: 'followups-and-backups',
      title: '8. Chat Follow-Up Edits, Lineage & Browser Backups',
      summary:
        'Refine individual deliverables conversationally after generation and protect your workspace with periodic JSON exports.',
      visualId: 'followup_lineage',
      steps: [
        'With a campaign active, ask Jennifer in Chat to adjust a specific deliverable (e.g., "make email 2 shorter" or "update landing CTA").',
        'Inspect the inline Before / After diff card inside Chat and click Apply Edit to update the package safely (or Dismiss to keep original).',
        'Need a sequel campaign (e.g., February follow-up)? Ask Jennifer to create a related revision package—parent lineage links automatically.',
        'Periodically open Settings -> Export / Import to download a complete JSON backup of profiles, guardrails, experts, chats, and packages.',
      ],
      examples: [
        {
          label: 'Conversational deliverable edit',
          promptOrValue: '"Jennifer, make email 2 shorter and switch the closing CTA to our booking URL."',
          outcome: 'Targets email_2 directly, runs Honesty Lint, and shows an inline Before/After approval card in Chat.',
        },
      ],
      bestPractices: [
        'Export a JSON backup before clearing browser site data or switching browsers, since IndexedDB storage is device-local.',
      ],
      tips: [
        'Note: Raw binary image blobs are excluded from lightweight JSON backups—export your Campaign ZIP when archiving rendered ad JPEGs.',
      ],
    },
  ];
}

export function buildFaqCategories(businessName: string): FaqCategory[] {
  const brand = businessName.trim() || 'this studio';
  return [
    {
      id: 'getting-started',
      title: 'Getting Started & AI Providers',
      description: 'Account setup, Demo Mode, API keys, and selecting models.',
      items: [
        {
          id: 'faq-no-key',
          question: 'Can I try the studio without creating an API key first?',
          answer:
            'Yes. Select "Demo" as your provider in Settings (or click "Activate Demo Mode" in the onboarding guide or Chat). Demo Mode runs completely offline in your browser and generates structured plans, deliverables, and ZIP exports using your Business Profile.',
        },
        {
          id: 'faq-providers',
          question: 'Which live AI providers are supported and which should I pick?',
          answer:
            'You can connect Groq, OpenRouter, or OpenAI directly from your browser. Groq offers very fast free-tier inference (such as llama-3.3-70b-versatile), OpenRouter unlocks multiple open and commercial models, and OpenAI provides direct paid GPT models billed by OpenAI.',
        },
        {
          id: 'faq-direct-vs-team',
          question: 'What is the difference between Direct and Team response modes?',
          answer:
            'Direct mode sends a single fast streaming request grounded in your Brand DNA and Business Profile. Team mode runs a multi-step sequence (Planner -> Specialist Experts -> Jennifer Synthesis), producing multi-perspective answers while using more API calls and tokens.',
        },
        {
          id: 'faq-reset-onboarding',
          question: 'How do I view the Onboarding Guide again later?',
          answer:
            'Open Settings -> Studio Configuration (or Help & Guide) and click "Restart onboarding guide". You can also browse every step, visual diagram, and workflow example anytime in the Guide tab.',
        },
      ],
    },
    {
      id: 'brand-honesty',
      title: 'Brand DNA & Honesty Safeguards',
      description: 'How the studio prevents fabricated claims, prices, or promises.',
      items: [
        {
          id: 'faq-honesty-lint',
          question: 'What is Honesty Lint and why did it flag my deliverable?',
          answer:
            `Honesty Lint automatically scans generated copy for common hospitality hallucinations: invented structures not in ${brand}'s profile, weather guarantees, unverified superlatives, unauthorized discounts, or invented urgency deadlines. Errors prevent Verified ZIP export until fixed or explicitly overridden.`,
        },
        {
          id: 'faq-edit-facts',
          question: 'Where do I update guest capacity, seasonal offerings, or nightly rates?',
          answer:
            'Open Business Profile (from the Chat sub-bar or Settings -> Studio Configuration). Updating your facts there immediately updates system prompts, Honesty Lint rules, and Demo Mode outputs across future turns.',
        },
        {
          id: 'faq-bilingual',
          question: 'How does Svenska / English / Bilingual output work?',
          answer:
            'Set your preferred output language globally in Settings or per campaign on the Plan Card and Wizard. Bilingual mode outputs paired Swedish and English sections for social posts, emails, and ads.',
        },
      ],
    },
    {
      id: 'campaigns-media',
      title: 'Campaigns, Ad Creatives, Emails & WordPress',
      description: 'Working inside Campaign Packages and exporting channel-ready assets.',
      items: [
        {
          id: 'faq-photo-exif',
          question: 'Are uploaded photos sent to external servers or kept with GPS metadata?',
          answer:
            'No. Uploaded photos stay inside your browser IndexedDB storage and are automatically re-encoded via Canvas on import, which strips EXIF metadata (including GPS coordinates) before saving.',
        },
        {
          id: 'faq-logo-overlay',
          question: 'How do I add our logo on top of an ad creative?',
          answer:
            'Upload your transparent PNG or JPEG logo in the Photo Library and tag its source as "logo". Inside the Ad Creative Editor, pick your photo first, then select the logo in the Logo Overlay controls to adjust position, width percentage, and opacity.',
        },
        {
          id: 'faq-email-consent',
          question: 'Why must I confirm outreach consent before exporting Verified ZIPs?',
          answer:
            'Plain-text outreach emails require a manual confirmation that recipients opted in (such as past guests or warm inquiries) to support GDPR-responsible hospitality marketing. You can still inspect copy anytime via Draft Preview ZIP export.',
        },
        {
          id: 'faq-wordpress-paste',
          question: 'Should I copy WordPress Gutenberg Blocks or Custom HTML?',
          answer:
            'Use Gutenberg Blocks by default—pasting directly into the WordPress Block Editor creates native structured blocks scoped with .ht-landing classes so your theme stays intact and wpautop does not break paragraphs.',
        },
      ],
    },
    {
      id: 'privacy-troubleshooting',
      title: 'Privacy, Backups & Troubleshooting',
      description: 'Key security, backups, rate limits, and local storage tips.',
      items: [
        {
          id: 'faq-key-security',
          question: 'Where is my API key stored and who can see it?',
          answer:
            'Your API key never touches an application server—requests go straight from your browser to your selected AI provider. When "Remember key" is active, the key is encrypted using Web Crypto AES-GCM inside local IndexedDB.',
        },
        {
          id: 'faq-unreadable-key',
          question: 'Why did Settings say my stored API key could not be decrypted?',
          answer:
            'Browser encryption keys are bound to your current origin and browser storage. If cookies/site storage were partially cleared or you switched from HTTP to HTTPS, simply paste and validate the key once more to re-encrypt it.',
        },
        {
          id: 'faq-backup',
          question: 'How do I move my chats, Brand DNA, and campaigns to another computer?',
          answer:
            'Open Settings -> 7. Backup & Data -> Export / Import to download a JSON backup file (API keys are never included in backups for safety), then import that file on your other browser.',
        },
        {
          id: 'faq-rate-limit',
          question: 'What should I do if generation stops with a Rate Limit or Timeout error?',
          answer:
            'Wait briefly and click Retry Failed in the Campaign header (already completed deliverables are preserved so you do not lose prior steps), or switch to another free/fast model in Settings.',
        },
      ],
    },
  ];
}
