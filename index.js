// Punto de entrada: la tarea de ubicación debe definirse en el scope global ANTES
// de montar la app, para que TaskManager la encuentre incluso cuando Android
// relanza el JS en modo headless (app cerrada, foreground service activo).
import './src/tasks/locationTask';
import 'expo-router/entry';
