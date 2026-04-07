# PowerChat — Architecture Plan

## Overview
In-report messaging system for Power BI. Users send messages to colleagues via Power Automate flows. Messages stored in a database, read as DirectQuery. Notifications appear inside the visual.

---

## Table Structure

### Messages Table (one row per message)
| Column | Type | Purpose |
|---|---|---|
| id | int | Message ID |
| subject | text | Subject line |
| message | text | Body |
| sender_email | text | Who sent it |
| recipient_emails | text | Comma-separated or JSON array of recipients |
| group_name | text | Optional — group name if sent to a group |
| created_at | datetime | When sent |
| parent_id | int (nullable) | Reply-to message ID (for threading — future) |

### Message_Status Table (one row per recipient per message)
| Column | Type | Purpose |
|---|---|---|
| message_id | int | FK to Messages |
| recipient_email | text | Individual recipient |
| is_read | boolean | Has this recipient read it? |
| read_at | datetime | When they read it |

### People Table (directory for autocomplete)
| Column | Type | Purpose |
|---|---|---|
| email | text | Email address |
| name | text | Display name |
| group_name | text | Which group(s) they belong to |

---

## Data Roles (Visual Field Wells)
| Role | Source | Purpose |
|---|---|---|
| Message Subject | Messages | Display |
| Message Body | Messages | Display |
| Name | People | Autocomplete + display |
| Email | People | Autocomplete + recipient matching |
| Date | Messages | Timestamp |
| Is Read | Message_Status | Read flag |
| Group Name | People | Group filtering + autocomplete |
| Search Fields | People | Extra columns to search against |
| Recipient Emails | Messages | Who the message is for |

---

## Recipient Input Logic
To field has a toggle button cycling: Recipients -> Groups -> Both
- Recipients mode: Autocomplete shows individual names/emails from People table
- Groups mode: Autocomplete shows unique group names
- Both mode: Shows both, groups prefixed with icon
- When group selected: Power Automate flow resolves to all emails in that group

---

## Communication Channel Setting (Format Pane)
Mode dropdown: Power Automate / Email API
- Power Automate: Shows Send Message URL + Mark Read URL
- Email API: Shows API endpoint, API key/token, sender address

---

## Current User Identity
Power BI doesn't expose user email to custom visuals. Use RLS:
- Power Query filters Messages where recipient_email = USERPRINCIPALNAME()
- Visual renders whatever it receives — no identity logic needed

---

## Implement Now
- [ ] Rename senderName/senderEmail data roles to name/email (generic)
- [ ] Add recipient_emails, group_name data roles
- [ ] Autocomplete To field from People data with filter-while-typing
- [ ] Group/Recipients/Both toggle on To field
- [ ] Communication channel setting (Power Automate first)
- [ ] Search fields data role for extended autocomplete matching

## Future Improvements
- [ ] parent_id field — threaded replies (reply button on message detail)
- [ ] Message status beyond read: delivered, read, archived, flagged
- [ ] Priority field (high/normal/low) with visual indicator
- [ ] Attachments — link to SharePoint/OneDrive URLs
- [ ] @mentions in message body with highlight + notify
- [ ] Read receipts — show sender who has read their message
- [ ] Search/filter within notification panel
- [ ] Message categories/tags
- [ ] Bulk actions (mark all read, archive)
- [ ] Email channel integration (Microsoft Graph API)
- [ ] Teams channel integration
- [ ] Scheduled messages (send later)
- [ ] Message templates (quick replies)

---

## Technical Patterns (from CLAUDE.md)
- Data roles use colIdx pattern: `cols.findIndex(c => c.roles?.[role])`
- Settings via CSS variable pipeline — live rendering without DOM rebuild
- metadata.objects: always full-replace, never merge
- No-data state: show landing page, hide format pane cards
- ItemDropdown stored as "text" type in capabilities
