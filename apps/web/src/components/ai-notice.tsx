/** The notice people agree to. If its meaning changes, raise AI_CONSENT_VERSION in shared. */
export function AiNotice() {
  return (
    <div className="space-y-2 text-sm text-muted-foreground">
      <p>
        TaskSight uses Google Gemini. When AI is on, the tasks in the workspace and the text you
        type into AI features are sent to Google. Google may use this content to improve its
        products, and people at Google may read it.
      </p>
      <p>
        <strong className="font-medium text-foreground">Use made-up data only.</strong> Do not
        include names, contact details or anything private or sensitive.
      </p>
      <p>
        AI features are for people aged 18 or over. You can turn this off at any time. Content
        already sent cannot be taken back.
      </p>
    </div>
  );
}
