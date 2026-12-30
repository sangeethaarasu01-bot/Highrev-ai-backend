export type DeploymentMode = "validate" | "deploy";
export type DeploymentPhase = "checking" | "validating" | "deploying";

export type DeploymentProblem = {
  component: string;
  message: string;
  artifactId?: string;
  line?: number;
};

export type DeploymentProgress = {
  componentsDone: number;
  componentsTotal: number;
  testsDone: number;
  testsTotal: number;
};

export type DeploymentRun = {
  id: string;
  mode: DeploymentMode;
  status: "running" | "succeeded" | "failed";
  phase: DeploymentPhase;
  fingerprint: string;
  connectionId: string;
  orgName: string;
  environment: "production" | "sandbox";
  author?: string;
  componentCount: number;
  components: string[];
  packageXml: string;
  validationId?: string;
  deployId?: string;
  progress?: DeploymentProgress;
  problems: DeploymentProblem[];
  errorMessage?: string;
  startedAt: string;
  finishedAt?: string;
};
