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
        title: 'Save and run the plan',
        body: 'Save the reviewed draft to the Plan library. In Test bench, select a matching simulated device and run the saved plan.',
        destination: '/tests',
        link: 'Open test bench',
      },
    ],
  },
  {
    id: 'setup',
    title: 'Prepare a bench connection',
    steps: [
      {
        title: 'Pick the device profile and adapter',
        body: 'Select the device profile and adapter in Hardware setup. Review the connection checklist for Simulation, Serial, or MQTT.',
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
        body: 'Run a read-only test plan on a known healthy device. Mark that result as the baseline for later comparisons.',
        destination: '/tests',
        link: 'Open test bench',
      },
    ],
  },
  {
    id: 'llm',
    title: 'Connect an LLM and configure tokens',
    steps: [
      {
        title: 'Identify the model and endpoint',
        body: 'Start a model server or gateway that supports Chat Completions and JSON-object responses. Find the installed model ID and the base URL that Flask can reach. Include /v1 if your server uses it. HardwareTester adds /chat/completions for you.',
      },
      {
        title: 'Configure the Flask environment',
        body: 'Replace the model ID and base URL with the values for your model server. These defaults point to a server on the Windows host.',
        environment: true,
      },
      {
        title: 'Put each token in the right place',
        body: 'LAB_AI_API_KEY belongs to the Flask process. It authenticates requests from Flask to the model server and can be empty for a local model server that accepts requests without a key. LAB_API_TOKEN is a separate optional token for requests from this browser to Flask. If you configured it on Flask, enter the matching value in Lab settings under Backend API token. Account sign-in uses the workspace account.',
        destination: '/settings?tab=engine',
        link: 'Open engine settings',
      },
      {
        title: 'Verify the connection',
        body: 'After restarting Flask, refresh the configuration status and test the model. A successful check confirms that Flask can reach the endpoint and the model can return JSON.',
        connection: true,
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
