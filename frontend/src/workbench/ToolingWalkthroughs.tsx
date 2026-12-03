import { Link, useSearchParams } from 'react-router-dom';
import { LlmConnectionCheck, LlmEnvironmentExample } from './LlmConnection';

type GuideStep = {
  title: string;
  body: string;
  destination?: string;
  link?: string;
  environment?: boolean;
  connection?: boolean;
};

const guides: { id: string; title: string; steps: GuideStep[] }[] = [
  {
    id: 'inventory',
    title: 'Compare two Raspberry Pi captures',
    steps: [
      {
        title: 'Choose the captures',
        body: 'Open Raspberry Pi and select the newer capture. In the demo, choose Demo Pi follow-up.',
        destination: '/pi',
        link: 'Open Raspberry Pi',
      },
      {
        title: 'Inspect the API request',
        body: 'Select the earlier capture as the baseline. Hover over Compare captures or use its information button. The request shows the selected inventory and baseline IDs.',
      },
      {
        title: 'Read the drift report',
        body: 'Select Compare captures. The demo changes the kernel, boot configuration hash, and SSH state. The NetworkManager observation is unavailable.',
      },
    ],
  },
  {
    id: 'logs',
    title: 'Trace a simulated failure through the logs',
    steps: [
      {
        title: 'Run the stress test',
        body: 'Select a connected simulated device and choose Run stress test. Wait for the expected fault and recovery cases to finish.',
        destination: '/ai-tooling?tool=stress',
        link: 'Open simulator stress test',
      },
      {
        title: 'Interpret the errors',
        body: 'Review recent logs. Compare the timeout and invalid reading entries with the corresponding cases in the passing stress report.',
        destination: '/ai-tooling?tool=logs',
        link: 'Open log interpretation',
      },
      {
        title: 'Inspect the run evidence',
        body: 'In Validation suites, open the stress report to see each attempt and the recorded restoration outcome.',
        destination: '/suites',
        link: 'Open validation suites',
      },
    ],
  },
  {
    id: 'tests',
    title: 'Build a test from synthetic readings',
    steps: [
      {
        title: 'Generate a draft',
        body: 'Choose a device profile, enter its expected range and a fixture seed, then generate a draft.',
        destination: '/ai-tooling?tool=tests',
        link: 'Open test builder',
      },
      {
        title: 'Review the cases',
        body: 'Both limits should pass. The values outside the limits should fail. Reuse the seed and inputs to reproduce the same readings.',
      },
      {
        title: 'Save the plan and draft a suite',
        body: 'Save the reviewed plan to the Plan library. Choose a saved emulator scenario and set the whole-run outcome you expect. Open the suite editor to review the case, add more cases, and save the suite.',
        destination: '/ai-tooling?tool=tests',
        link: 'Open test builder',
      },
    ],
  },
  {
    id: 'setup',
    title: 'Prepare a bench connection',
    steps: [
      {
        title: 'Pick the device profile and adapter',
        body: 'Select the device profile and adapter in Hardware setup. Save the combination as a named preset if you use it often. Each adapter has its own connection checklist.',
        destination: '/ai-tooling?tool=setup',
        link: 'Open hardware setup',
      },
      {
        title: 'Check the first reading',
        body: 'Open Devices, select the intended device, and use the connection diagnostic to confirm the first reading is plausible for the profile.',
        destination: '/devices',
        link: 'Open devices',
      },
      {
        title: 'Record a baseline',
        body: 'Choose the connected device in Hardware setup, complete the checklist, and open the prepared Connection & health plan. Run it, then open Results and mark the passing run as the baseline under Analysis. Compare later runs on the same device and plan.',
        destination: '/ai-tooling?tool=setup',
        link: 'Open hardware setup',
      },
    ],
  },
  {
    id: 'llm',
    title: 'Connect an LLM and configure tokens',
    steps: [
      {
        title: 'Choose a reply mode',
        body: 'For the offline walkthrough, use simulated replies. For an endpoint, find the model ID and base URL of a server that supports Chat Completions and JSON-object responses. Include /v1 if your server uses it. HardwareTester adds /chat/completions.',
      },
      {
        title: 'Configure the Flask environment',
        body: 'Choose the reply mode and where Flask runs, then use the matching environment example. For an endpoint, replace the model ID and base URL. Set LAB_AI_MAX_OUTPUT_TOKENS to limit the length of each reply.',
        environment: true,
      },
      {
        title: 'Put each token in the right place',
        body: 'Simulated replies use no model API key. For an endpoint that requires one, set LAB_AI_API_KEY on Flask. LAB_API_TOKEN is a separate optional token for browser requests to Flask. If you configured one, enter the matching value in Lab settings under Backend API token.',
        destination: '/settings?tab=engine',
        link: 'Open engine settings',
      },
      {
        title: 'Verify a reply',
        body: 'After restarting Flask, refresh the configuration status and run the reply check. A simulated result confirms the local JSON reply path. An endpoint result confirms that Flask reached the model and received the expected JSON.',
        connection: true,
      },
      {
        title: 'Evaluate one fixture',
        body: 'Choose a synthetic log or suggestion case, set an output cap, and check expected and extra items. In endpoint mode, the tool makes one model request and shows provider-reported usage alongside the simulator estimate when available.',
        destination: '/ai-tooling?tool=model',
        link: 'Open the model and token lab',
      },
    ],
  },
];

export default function ToolingWalkthroughs({
  connected,
  canOperate,
}: {
  connected: boolean;
  canOperate: boolean;
}) {
  const [params] = useSearchParams();
  const guide = guides.find(({ id }) => id === params.get('guide')) ?? guides[0];
  const specifiedStep = Number(params.get('step'));
  const index =
    Number.isInteger(specifiedStep) && specifiedStep >= 0 && specifiedStep < guide.steps.length
      ? specifiedStep
      : 0;
  const step = guide.steps[index];
  const route = (id: string, position: number) =>
    `/ai-tooling?tool=walkthroughs&guide=${id}&step=${position}`;

  return (
    <section className="panel settings-panel ai-tooling-panel">
      <h2>Focused walkthroughs</h2>
      <nav className="ai-tooling-guide-list" aria-label="Walkthroughs">
        {guides.map((item) => (
          <Link
            key={item.id}
            className="button secondary"
            to={route(item.id, 0)}
            aria-current={item.id === guide.id ? 'true' : undefined}
          >
            {item.title}
          </Link>
        ))}
      </nav>
      <div className="ai-tooling-results">
        <p>
          Step {index + 1} of {guide.steps.length}
        </p>
        <h3>{step.title}</h3>
        <p>{step.body}</p>
        {step.environment && <LlmEnvironmentExample />}
        {step.connection && <LlmConnectionCheck connected={connected} canOperate={canOperate} />}
        <div className="ai-tooling-actions">
          {step.destination && (
            <Link className="button primary" to={step.destination}>
              {step.link}
            </Link>
          )}
          {index > 0 && (
            <Link className="button secondary" to={route(guide.id, index - 1)}>
              Previous step
            </Link>
          )}
          {index < guide.steps.length - 1 && (
            <Link className="button secondary" to={route(guide.id, index + 1)}>
              Next step
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
