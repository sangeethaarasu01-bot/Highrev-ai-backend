export const ANALYSIS_SEVERITIES = [
  "Critical",
  "High",
  "Medium",
  "Low",
  "Informational",
] as const;

export type AnalysisSeverity = (typeof ANALYSIS_SEVERITIES)[number];

export const ANALYSIS_CATEGORIES = [
  "Organization Overview",
  "Metadata Analysis",
  "Object and Field Analysis",
  "Apex Code Analysis",
  "LWC Analysis",
  "Flow Analysis",
  "Security Analysis",
  "Dependency Analysis",
  "Architecture Analysis",
  "Technical Debt Analysis",
  "Risk Identification",
  "Optimization Recommendations",
] as const;

export type AnalysisCategory = (typeof ANALYSIS_CATEGORIES)[number];

export type AnalysisFindingStatus = "open" | "acknowledged" | "resolved";

export type ClaudeAnalysisFinding = {
  title: string;
  description: string;
  category: AnalysisCategory;
  severity: AnalysisSeverity;
  affectedComponent: string;
  componentApiName: string;
  evidence: string;
  technicalExplanation: string;
  recommendation: string;
  impact: string;
  suggestedRemediation: string;
};

export type ClaudeAnalysisResponse = {
  analysisStatus: "complete" | "incomplete";
  completenessNotes?: string;
  executiveSummary: string;
  riskSummary: string;
  findings: ClaudeAnalysisFinding[];
};