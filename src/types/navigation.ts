// Navigation param list types for React Navigation
import type { NavigatorScreenParams } from '@react-navigation/native';

export type MoreStackParamList = {
  MoreHome: undefined;
  Settings: undefined;
  Alerts: undefined;
  Report: undefined;
};

export type RootTabParamList = {
  Home: undefined;
  Schedule: undefined;
  WhatGoesWhere: undefined;
  Centres: undefined;
  More: NavigatorScreenParams<MoreStackParamList> | undefined;
};
