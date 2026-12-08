"use client";

import Link from "next/link";
import { ArrowRight, ArrowRightLeft, CalendarClock } from "lucide-react";
import { followUpChatEvent } from "@/lib/follow-up-chat-event";
import { followUpSourceLabel } from "@/lib/workflow-calendar";
import { formatInTimezone } from "@/lib/timezone";
import type { ChatMessage } from "@/lib/chat-types";
import "./FollowUpSystemCard.css";

export function FollowUpSystemCard({ message, fresh }: { message: ChatMessage; fresh: boolean }) {
  const event = followUpChatEvent(message);
  if (!event) return null;
  return <div className="follow-up-notice-wrapper">
    <article aria-label="Follow-up reassignment notification" className={`follow-up-notice-card ${fresh ? "follow-up-notice-fresh" : ""}`}>
      <span className="follow-up-notice-label">System update</span>
      <h3 className="follow-up-notice-heading"><ArrowRightLeft aria-hidden="true" size={17} />Follow-up Reassigned</h3>
      <p className="follow-up-notice-company">{event.company}</p>
      <p className="follow-up-notice-title">{event.title}</p>
      <div className="follow-up-notice-transfer">
        <div><span>From</span><strong>{event.from}</strong></div>
        <ArrowRight aria-hidden="true" size={18} />
        <div><span>To</span><strong>{event.to}</strong></div>
      </div>
      <p className="follow-up-notice-detail">Reassigned by <strong>{event.by}</strong></p>
      <p className="follow-up-notice-schedule"><CalendarClock aria-hidden="true" size={14} />{formatInTimezone(event.startsAt)} IST</p>
      {event.sourceStep && <p className="follow-up-notice-detail">{followUpSourceLabel({ workflowOriginStep: event.sourceStep })}</p>}
      {message.canViewFollowUp === true ? <Link href={`/follow-ups?view=ALL&followUpId=${encodeURIComponent(event.followUpId)}`} className="follow-up-notice-link">View Follow-up <ArrowRight aria-hidden="true" size={13} /></Link>
        : <p className="follow-up-notice-access">Follow-up details are available to its assigned member and reporting superiors.</p>}
      <time dateTime={message.createdAt} className="follow-up-notice-time">{formatInTimezone(message.createdAt)} IST</time>
    </article>
  </div>;
}
