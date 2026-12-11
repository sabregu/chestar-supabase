// Punto de entrada: la tarea de ubicación debe definirse en el scope global ANTES
// de montar la app, para que TaskManager la encuentre incluso cuando Android
// relanza el JS en modo headless (app cerrada, foreground service activo).
import { LogBox } from 'react-native';

// Expo Dev Client intenta activar keep-awake antes de que la Activity Android termine de resumir.
LogBox.ignoreLogs(['Unable to activate keep awake']);

import './src/tasks/locationTask';
import 'expo-router/entry';
