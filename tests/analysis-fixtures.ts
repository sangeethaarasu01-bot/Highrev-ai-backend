import type { ClaudeAnalysisResponse } from "../src/modules/organization-analysis/organization-analysis.types.js";

export const SAMPLE_ANALYSIS_RESPONSE: ClaudeAnalysisResponse = {
  analysisStatus: "incomplete",
  completenessNotes: "Only object metadata snapshot was available in the test.",
  executiveSummary: "The org contains a custom Account-related object model sample.",
  riskSummary: "No critical risks identified in the provided sample metadata.",
  findings: [
    {
      title: "Custom object present",
      description: "A custom object SampleObj__c exists in extracted metadata.",
      category: "Object and Field Analysis",
      severity: "Informational",
      affectedComponent: "Custom Object",
      componentApiName: "SampleObj__c",
      evidence: "objects[].apiName = SampleObj__c with custom=true",
      technicalExplanation: "The extraction snapshot includes a custom object record.",
      recommendation: "Review object purpose and sharing model.",
      impact: "Low — informational inventory finding.",
      suggestedRemediation: "Document the object in your solution architecture.",
    },
  ],
};

export function jsonHeaders(retryAfter?: string): Headers {
  const headers = new Headers({ "content-type": "application/json" });
  if (retryAfter) {
    headers.set("retry-after", retryAfter);
  }
  return headers;
}
