import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useAuth } from "../auth/AuthContext";

export default function LoginScreen() {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const ok = await login(username, password);
    setBusy(false);
    if (!ok) setError("Invalid username or password.");
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.card}>
        <Text style={styles.title}>BUAYA Recorder</Text>
        <Text style={styles.subtitle}>Sign in to record</Text>

        <TextInput
          style={styles.input}
          placeholder="username"
          placeholderTextColor="#6b6b70"
          autoCapitalize="none"
          autoCorrect={false}
          value={username}
          onChangeText={(t) => {
            setUsername(t);
            if (error) setError(null);
          }}
        />
        <TextInput
          style={styles.input}
          placeholder="password"
          placeholderTextColor="#6b6b70"
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            if (error) setError(null);
          }}
          onSubmitEditing={onSubmit}
        />

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Pressable
          style={({ pressed }) => [
            styles.button,
            (busy || pressed) && styles.buttonDim,
          ]}
          onPress={onSubmit}
          disabled={busy}
        >
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>Sign in</Text>
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#0b0b0c",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  card: { gap: 14 },
  title: { color: "#fff", fontSize: 30, fontWeight: "700", textAlign: "center" },
  subtitle: {
    color: "#9a9aa0",
    fontSize: 15,
    textAlign: "center",
    marginBottom: 12,
  },
  input: {
    backgroundColor: "#161618",
    borderWidth: 1,
    borderColor: "#2a2a2e",
    borderRadius: 12,
    color: "#fff",
    fontSize: 17,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  error: { color: "#e5484d", fontSize: 14, textAlign: "center" },
  button: {
    backgroundColor: "#e5484d",
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: "center",
    marginTop: 6,
  },
  buttonDim: { opacity: 0.7 },
  buttonText: { color: "#fff", fontSize: 17, fontWeight: "700" },
});
