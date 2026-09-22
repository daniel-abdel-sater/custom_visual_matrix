"use strict";

export interface Message {
    id: number;
    subject: string;
    message: string;
    sender_name: string;
    sender_email: string;
    is_read: boolean;
    created_at: Date;
}

export interface Colors {
    panelBg: string;
    panelBorder: string;
    pageBg: string;
    titleText: string;
    bodyText: string;
    mutedText: string;
    iconColor: string;
    badgeBg: string;
    badgeText: string;
    accent: string;
    inputBg: string;
    inputBorder: string;
    inputText: string;
}

export interface FlowUrls {
    sendMessageUrl: string;
    markReadUrl: string;
}
