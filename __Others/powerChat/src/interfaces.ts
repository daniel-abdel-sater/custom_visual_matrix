"use strict";

export interface Message {
    id: string;
    subject: string;
    message: string;
    sender_name: string;
    sender_email: string;
    recipient_email: string;
    is_read: boolean;
    created_at: Date;
}

export interface Person {
    name: string;
    email: string;
    groups: string[];
}

export interface Colors {
    containerBg: string;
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

export type IconPosition = "top-left" | "top-right" | "top-center" | "bottom-left" | "bottom-right" | "bottom-center";

export interface IconLayout {
    direction: "horizontal" | "vertical";
    position: IconPosition;
    gap: number;
    padTop: number;
    padBottom: number;
    padLeft: number;
    padRight: number;
}
