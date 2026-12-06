import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import {
  createReportSchedule,
  deactivateReportSchedule,
  fetchReportSchedules,
  updateReportSchedule,
} from "../api/reports-api";
import { Button } from "../../../shared/ui/button";
import { SelectField, TextField } from "../../../shared/ui/forms/form-field";
import { ProblemSummary, toProblem } from "../../../shared/ui/forms/problem-summary";
import { useSessionFormDraft } from "../../../shared/forms/use-session-form-draft";
import { sessionManager } from "../../../shared/auth/session-manager";

export function ReportSchedulesPanel() {
  const queryClient = useQueryClient();
  const schedules = useQuery({
    queryKey: ["report-schedules"],
    queryFn: () => fetchReportSchedules(),
  });
  const [editing, setEditing] = useState<
    NonNullable<typeof schedules.data>["items"][number] | null
  >(null);
  const session = sessionManager.getSnapshot();
  const locationId = session?.locationScope[0] ?? "";
  const draftScope = useMemo(
    () => ({
      userId: session?.userId ?? "",
      tenantId: session?.tenantId ?? "",
      locationId,
    }),
    [session?.userId, session?.tenantId, locationId],
  );
  const draftIdentity = useMemo(
    () => ({
      formKind: "reportSchedule" as const,
      recordId: editing?.id ?? "new-report-schedule",
      locationId,
    }),
    [editing?.id, locationId],
  );
  const scheduleDraft = useSessionFormDraft({
    scope: draftScope,
    identity: draftIdentity,
    ...(editing ? { baseVersion: String(editing.version) } : {}),
    ready: Boolean(session),
  });
  const [reportType, setReportType] = useState(
    typeof scheduleDraft.values?.reportType === "string"
      ? scheduleDraft.values.reportType
      : "sales",
  );
  const [cadence, setCadence] = useState<"Daily" | "Weekly" | "Monthly">(
    scheduleDraft.values?.cadence === "Weekly" ||
      scheduleDraft.values?.cadence === "Monthly"
      ? scheduleDraft.values.cadence
      : "Daily",
  );
  const [format, setFormat] = useState(
    typeof scheduleDraft.values?.format === "string"
      ? scheduleDraft.values.format
      : "csv",
  );
  const [recipients, setRecipients] = useState(
    Array.isArray(scheduleDraft.values?.recipients) &&
      scheduleDraft.values.recipients.every(
        (value): value is string => typeof value === "string",
      )
      ? scheduleDraft.values.recipients.join(", ")
      : "owner@kwame.gh",
  );
  const [timeZoneId, setTimeZoneId] = useState(
    typeof scheduleDraft.values?.timeZoneId === "string"
      ? scheduleDraft.values.timeZoneId
      : "UTC",
  );
  const [isEnabled, setIsEnabled] = useState(
    typeof scheduleDraft.values?.isEnabled === "boolean"
      ? scheduleDraft.values.isEnabled
      : true,
  );

  const create = useMutation({
    mutationFn: createReportSchedule,
    onSuccess: async () => {
      scheduleDraft.clear();
      await queryClient.invalidateQueries({ queryKey: ["report-schedules"] });
    },
  });
  const deactivate = useMutation({
    mutationFn: deactivateReportSchedule,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["report-schedules"] });
    },
  });
  const update = useMutation({
    mutationFn: ({ id, expectedVersion }: { id: string; expectedVersion: number }) =>
      updateReportSchedule(id, {
        expectedVersion,
        reportType,
        cadence,
        format,
        timeZoneId,
        recipients: recipients
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean),
        isEnabled,
      }),
    onSuccess: async () => {
      scheduleDraft.clear();
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ["report-schedules"] });
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const input = {
      reportType,
      cadence,
      format,
      timeZoneId,
      recipients: recipients
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    };
    if (editing)
      update.mutate(
        { id: editing.id, expectedVersion: editing.version },
        {
          onError: () => {
            /* keep reviewed edits available for correction */
          },
        },
      );
    else create.mutate(input);
  }

  const problem = toProblem(
    schedules.error ?? create.error ?? update.error ?? deactivate.error,
  );

  function saveDraft(
    next: Partial<{
      reportType: string;
      cadence: "Daily" | "Weekly" | "Monthly";
      format: string;
      timeZoneId: string;
      recipients: string[];
      isEnabled: boolean;
    }>,
  ) {
    scheduleDraft.save({
      reportType,
      cadence,
      format,
      timeZoneId,
      recipients: recipients
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
      isEnabled,
      ...next,
    });
  }

  return (
    <section aria-label="Report schedules" className="space-y-4">
      <h2>Schedules</h2>
      {problem ? <ProblemSummary problem={problem} /> : null}
      {scheduleDraft.status === "restored" ? (
        <p role="status">
          Recovered your unsaved schedule edits. Review them before saving.
        </p>
      ) : null}
      {scheduleDraft.status === "stale" ? (
        <p role="alert">
          This schedule changed. Reload it and review the current version before saving.
        </p>
      ) : null}
      {create.isSuccess || update.isSuccess ? (
        <p role="status">Schedule saved.</p>
      ) : null}
      <form className="grid gap-3 md:grid-cols-2" onSubmit={submit}>
        <SelectField
          label="Report type"
          value={reportType}
          options={[
            { value: "sales", label: "Sales" },
            { value: "profit", label: "Profit" },
            { value: "stock", label: "Stock" },
            { value: "tax", label: "Tax" },
          ]}
          onChange={(event) => {
            setReportType(event.target.value);
            saveDraft({ reportType: event.target.value });
          }}
        />
        <SelectField
          label="Cadence"
          value={cadence}
          options={[
            { value: "Daily", label: "Daily" },
            { value: "Weekly", label: "Weekly" },
            { value: "Monthly", label: "Monthly" },
          ]}
          onChange={(event) => {
            setCadence(event.target.value as "Daily" | "Weekly" | "Monthly");
            saveDraft({
              cadence: event.target.value as "Daily" | "Weekly" | "Monthly",
            });
          }}
        />
        <SelectField
          label="Format"
          value={format}
          options={[
            { value: "csv", label: "CSV" },
            { value: "pdf", label: "PDF" },
          ]}
          onChange={(event) => {
            setFormat(event.target.value);
            saveDraft({ format: event.target.value });
          }}
        />
        <TextField
          label="Recipients"
          value={recipients}
          onChange={(event) => {
            setRecipients(event.target.value);
            saveDraft({
              recipients: event.target.value
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean),
            });
          }}
          hint="Comma-separated emails"
        />
        <TextField
          label="Time zone"
          value={timeZoneId}
          onChange={(event) => {
            setTimeZoneId(event.target.value);
            saveDraft({ timeZoneId: event.target.value });
          }}
          hint="Use an IANA time zone, for example Africa/Accra"
        />
        {editing ? (
          <>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={isEnabled}
                onChange={(event) => {
                  setIsEnabled(event.target.checked);
                  saveDraft({ isEnabled: event.target.checked });
                }}
              />{" "}
              Keep this schedule enabled
            </label>
            <p className="md:col-span-2">
              Review: {reportType} · {cadence} · {format} · recipients {recipients} ·
              next run will be recalculated in {timeZoneId}.
            </p>
          </>
        ) : null}
        <Button type="submit" disabled={create.isPending || update.isPending}>
          {editing ? "Save schedule" : "Create schedule"}
        </Button>
        {editing ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              scheduleDraft.clear();
              setEditing(null);
            }}
          >
            Cancel edit
          </Button>
        ) : null}
      </form>
      <ul>
        {(schedules.data?.items ?? []).map((schedule) => (
          <li key={schedule.id} className="flex flex-wrap items-center gap-2">
            <span>
              {schedule.reportType} · {schedule.cadence} · {schedule.format} ·{" "}
              {(schedule.isEnabled ?? schedule.isActive) ? "Active" : "Inactive"} · next
              run{" "}
              {new Intl.DateTimeFormat(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: schedule.timeZoneId,
              }).format(new Date(schedule.nextRunAt))}{" "}
              ({schedule.timeZoneId})
            </span>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setEditing(schedule);
                setReportType(schedule.reportType);
                setCadence(schedule.cadence as "Daily" | "Weekly" | "Monthly");
                setFormat(schedule.format);
                setRecipients(schedule.recipients.join(", "));
                setTimeZoneId(schedule.timeZoneId);
                setIsEnabled(schedule.isEnabled ?? schedule.isActive);
              }}
            >
              Edit schedule
            </Button>
            {schedule.isActive ? (
              <Button
                type="button"
                onClick={() => {
                  deactivate.mutate(schedule.id);
                }}
              >
                Deactivate
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
