import React, { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeOut, ZoomIn, ZoomOut } from "react-native-reanimated";

export interface AppModalAction {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "danger";
}

export interface AppModalProps {
  visible: boolean;
  title: string;
  message?: string;
  onClose: () => void;
  actions?: AppModalAction[];
  children?: React.ReactNode;
}

const EXIT_DURATION_MS = 160;

/**
 * Modal animado reutilizable para React Native / Expo.
 * Reemplaza Alert.alert / Alert.prompt con animación 60fps en UI Thread (react-native-reanimated).
 * Mantiene el Modal montado brevemente al cerrar para que FadeOut y ZoomOut completen sin cortes.
 */
export function AppModal({ visible, title, message, onClose, actions, children }: AppModalProps) {
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      return;
    }
    const t = setTimeout(() => setMounted(false), EXIT_DURATION_MS);
    return () => clearTimeout(t);
  }, [visible]);

  if (!mounted) return null;

  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      {visible ? (
        <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(150)} style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Cerrar" />
          <Animated.View entering={ZoomIn.springify().damping(18).stiffness(260)} exiting={ZoomOut.duration(140)} style={styles.card}>
            <Text style={styles.title}>{title}</Text>
            {message ? <Text style={styles.message}>{message}</Text> : null}
            {children}
            {actions && actions.length > 0 ? (
              <View style={styles.actions}>
                {actions.map((act, idx) => (
                  <Pressable
                    key={`${act.label}-${idx}`}
                    onPress={act.onPress}
                    style={[
                      styles.button,
                      act.variant === "danger"
                        ? styles.btnDanger
                        : act.variant === "secondary"
                          ? styles.btnSecondary
                          : styles.btnPrimary
                    ]}
                  >
                    <Text style={act.variant === "secondary" ? styles.btnSecondaryText : styles.btnPrimaryText}>
                      {act.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </Animated.View>
        </Animated.View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20
  },
  card: {
    width: "100%",
    maxWidth: 380,
    borderRadius: 16,
    backgroundColor: "#ffffff",
    padding: 20,
    gap: 12
  },
  title: {
    fontSize: 18,
    fontWeight: "600",
    color: "#0f172a"
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    color: "#475569"
  },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 4
  },
  button: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10
  },
  btnPrimary: {
    backgroundColor: "#2563eb"
  },
  btnSecondary: {
    backgroundColor: "#f1f5f9"
  },
  btnDanger: {
    backgroundColor: "#dc2626"
  },
  btnPrimaryText: {
    color: "#ffffff",
    fontWeight: "600",
    fontSize: 14
  },
  btnSecondaryText: {
    color: "#334155",
    fontWeight: "600",
    fontSize: 14
  }
});
