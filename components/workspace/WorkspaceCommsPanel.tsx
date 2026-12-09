import React from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckSquare,
  Mail,
  Plus,
  Trash2,
} from 'lucide-react';
import { due } from '../../services/invoiceBalance';
import { formatBDT } from '../../i18n';
import { sanitizePdfFilename } from '../../services/invoicePdf';
import { useWorkspace } from './WorkspaceContext';

export const WorkspaceCommsPanel: React.FC = () => {
  const {
    t,
    theme,
    profile,
    invoices,
    unpaidQueue,
    selectedReminderIds,
    handleSendBulkReminders,
    handleToggleReminderSelect,
    handlePopulateEmailFromInvoice,
    handleQuickCollectionTask,
    emailLocale,
    handleChangeEmailLocale,
    emailInvoiceId,
    emailTo,
    setEmailTo,
    emailSubject,
    setEmailSubject,
    emailBody,
    setEmailBody,
    attachInvoicePdf,
    setAttachInvoicePdf,
    handleSendEmail,
    unpaidInvoices,
    eventSummary,
    setEventSummary,
    eventDate,
    setEventDate,
    eventTime,
    setEventTime,
    eventNotes,
    setEventNotes,
    handleScheduleCalendarEvent,
    calendarEvents,
    handleDeleteCalendarEvent,
    taskLists,
    selectedTaskListId,
    handleChangeTaskList,
    lowStockItems,
    handleQuickAddRestockTask,
    newTaskTitle,
    setNewTaskTitle,
    newTaskDue,
    setNewTaskDue,
    newTaskNotes,
    setNewTaskNotes,
    handleCreateTask,
    tasks,
    handleToggleTask,
    handleDeleteTask,
  } = useWorkspace();

  return (
    <div className="space-y-6">
      {unpaidQueue.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-amber-50 text-amber-700 rounded-lg shrink-0">
                <AlertTriangle size={18} />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {t.wsOverdueQueueTitle} ({unpaidQueue.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t.wsOverdueQueueDesc}
                </p>
              </div>
            </div>

            {selectedReminderIds.length > 0 && (
              <button
                type="button"
                onClick={handleSendBulkReminders}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
              >
                <Mail size={13} /> {t.wsSendSelectedReminders} (
                {selectedReminderIds.length})
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
            {unpaidQueue.map(({ invoice: inv, email, ageDays }) => {
              const checked = selectedReminderIds.includes(inv.id);
              return (
                <div
                  key={inv.id}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <label className="flex items-center gap-2.5 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!email}
                      checked={checked}
                      onChange={() =>
                        handleToggleReminderSelect(inv.id)
                      }
                      className="rounded border-slate-300 disabled:opacity-40"
                    />
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 truncate">
                        <span className="font-mono">
                          {inv.invoiceNumber}
                        </span>{' '}
                        — {inv.customerName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {email ? email : 'No customer email on file'} ·{' '}
                        {ageDays === 0 ? 'Today' : `${ageDays}d old`}
                      </p>
                    </div>
                  </label>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="font-mono font-semibold text-slate-900 tabular-nums mr-1">
                      {formatBDT(due(inv))}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handlePopulateEmailFromInvoice(inv.id)
                      }
                      className="px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                    >
                      Gmail
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEventSummary(
                          `Follow up: ${inv.invoiceNumber} (${inv.customerName})`
                        );
                        setEventNotes(
                          `Unpaid balance: ${formatBDT(due(inv))}`
                        );
                      }}
                      className="px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                    >
                      Calendar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickCollectionTask(inv)}
                      className="px-2.5 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100"
                    >
                      {t.addRestockTask}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Gmail Composer */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-2 pb-4 border-b border-slate-100">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
                <Mail size={18} />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {t.wsGmailTitle}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t.wsGmailDesc}
                </p>
              </div>
            </div>
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg text-[11px] shrink-0">
              <button
                type="button"
                onClick={() => handleChangeEmailLocale('en')}
                className={`px-2 py-1 rounded ${
                  emailLocale === 'en'
                    ? 'bg-white text-slate-900 shadow-sm font-medium'
                    : 'text-slate-600'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => handleChangeEmailLocale('bn')}
                className={`px-2 py-1 rounded ${
                  emailLocale === 'bn'
                    ? 'bg-white text-slate-900 shadow-sm font-medium'
                    : 'text-slate-600'
                }`}
              >
                বাংলা
              </button>
            </div>
          </div>

          <form onSubmit={handleSendEmail} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="ws-email-invoice">
                Pre-fill from Invoice
              </label>
              <select
                id="ws-email-invoice"
                value={emailInvoiceId}
                onChange={(e) =>
                  handlePopulateEmailFromInvoice(e.target.value)
                }
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">Select invoice (optional)</option>
                {invoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNumber} — {inv.customerName} (
                    {inv.paid ? t.paid : t.unpaid})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Recipient Email *
              </label>
              <input
                type="email"
                required
                value={emailTo}
                onChange={(e) => setEmailTo(e.target.value)}
                placeholder="customer@example.com"
                className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus}`}
              />
              {profile?.businessEmail?.trim() && (
                <p className="text-[11px] text-slate-500 mt-1">
                  Reply-To: {profile.businessEmail.trim()}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Subject *
              </label>
              <input
                type="text"
                required
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                placeholder="Invoice summary or payment reminder"
                className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus}`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Message *
              </label>
              <textarea
                rows={5}
                required
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                placeholder="Write your message..."
                className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus} resize-y`}
              />
            </div>

            {emailInvoiceId && (
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachInvoicePdf}
                  onChange={(e) => setAttachInvoicePdf(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>
                  {t.wsAttachInvoicePdf} (
                  {sanitizePdfFilename(
                    invoices.find((i) => i.id === emailInvoiceId)
                      ?.invoiceNumber || 'invoice'
                  )}
                  )
                </span>
              </label>
            )}

            <button
              type="submit"
              className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
            >
              <Mail size={14} /> {t.wsSendEmail}
            </button>
          </form>
        </section>

        {/* Google Calendar Reminders */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
            <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
              <Calendar size={18} />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                {t.wsCalendarTitle}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {t.wsCalendarDesc}
              </p>
            </div>
          </div>

          {unpaidInvoices.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {unpaidInvoices.slice(0, 2).map((inv) => (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => {
                    setEventSummary(
                      `Follow up: ${inv.invoiceNumber} (${inv.customerName})`
                    );
                    setEventNotes(
                      `Unpaid balance: ${formatBDT(due(inv))}`
                    );
                  }}
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200"
                >
                  + {inv.invoiceNumber}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={handleScheduleCalendarEvent}
            className="space-y-3"
          >
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Reminder Title *
              </label>
              <input
                type="text"
                required
                value={eventSummary}
                onChange={(e) => setEventSummary(e.target.value)}
                placeholder="e.g. Collect payment / Restock oil"
                className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus}`}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="ws-event-date">
                  Date *
                </label>
                <input
                  id="ws-event-date"
                  type="date"
                  required
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="ws-event-time">
                  Time
                </label>
                <input
                  id="ws-event-time"
                  type="time"
                  value={eventTime}
                  onChange={(e) => setEventTime(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                />
              </div>
            </div>
            <div>
              <input
                type="text"
                value={eventNotes}
                onChange={(e) => setEventNotes(e.target.value)}
                placeholder="Optional description"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
            >
              <Calendar size={14} /> {t.wsCreateEvent}
            </button>
          </form>

          <div className="pt-3 border-t border-slate-100 space-y-2 max-h-56 overflow-y-auto">
            {calendarEvents.length === 0 ? (
              <p className="text-xs text-slate-500">
                No upcoming calendar events found.
              </p>
            ) : (
              calendarEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="py-2 flex items-start justify-between gap-2 border-b border-slate-100 last:border-b-0"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-900 truncate">
                      {ev.summary}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {(ev.start.dateTime || ev.start.date || '').slice(
                        0,
                        16
                      ).replace('T', ' ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteCalendarEvent(ev)}
                    aria-label={`${t.delete} ${ev.summary}`}
                    className="p-1 text-slate-400 hover:text-red-600 rounded"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Google Tasks Store Checklist */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
                <CheckSquare size={18} />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {t.wsTasksTitle}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t.wsTasksDesc}
                </p>
              </div>
            </div>
          </div>

          {taskLists.length > 0 && (
            <select
              aria-label="Task list"
              value={selectedTaskListId}
              onChange={(e) => void handleChangeTaskList(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              {taskLists.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.title}
                </option>
              ))}
            </select>
          )}

          {lowStockItems.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {lowStockItems.slice(0, 2).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleQuickAddRestockTask(item)}
                  className="px-2.5 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100"
                >
                  + Restock {item.sku}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleCreateTask} className="space-y-2.5">
            <input
              type="text"
              required
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="New store task..."
              className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus}`}
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                aria-label="Task due date"
                value={newTaskDue}
                onChange={(e) => setNewTaskDue(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono"
              />
              <input
                type="text"
                value={newTaskNotes}
                onChange={(e) => setNewTaskNotes(e.target.value)}
                placeholder="Notes"
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
            >
              <Plus size={14} /> {t.wsAddTask}
            </button>
          </form>

          <div className="pt-3 border-t border-slate-100 space-y-2 max-h-56 overflow-y-auto">
            {tasks.length === 0 ? (
              <p className="text-xs text-slate-500">
                No tasks in this list yet.
              </p>
            ) : (
              tasks.map((task) => {
                const done = task.status === 'completed';
                return (
                  <div
                    key={task.id}
                    className="py-2 flex items-start justify-between gap-2 border-b border-slate-100 last:border-b-0"
                  >
                    <label className="flex items-start gap-2 cursor-pointer min-w-0">
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={() => handleToggleTask(task)}
                        className="mt-0.5 rounded border-slate-300"
                      />
                      <div className="min-w-0">
                        <p
                          className={`text-xs font-medium truncate ${
                            done
                              ? 'line-through text-slate-400'
                              : 'text-slate-900'
                          }`}
                        >
                          {task.title}
                        </p>
                        {task.due && (
                          <p className="text-[11px] text-slate-500 font-mono">
                            Due {task.due.slice(0, 10)}
                          </p>
                        )}
                      </div>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleDeleteTask(task)}
                      aria-label={`${t.delete} ${task.title}`}
                      className="p-1 text-slate-400 hover:text-red-600 rounded shrink-0"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
