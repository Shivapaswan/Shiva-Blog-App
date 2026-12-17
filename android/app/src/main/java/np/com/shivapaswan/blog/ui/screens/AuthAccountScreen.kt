package np.com.shivapaswan.blog.ui.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Devices
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Language
import androidx.compose.material.icons.filled.LockReset
import androidx.compose.material.icons.filled.MarkEmailRead
import androidx.compose.material.icons.filled.OpenInNew
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Smartphone
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import coil.compose.AsyncImage
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.launch
import np.com.shivapaswan.blog.ui.theme.BrandGold
import np.com.shivapaswan.blog.ui.theme.BrandSlate
import np.com.shivapaswan.blog.ui.viewmodel.MainViewModel
import np.com.shivapaswan.blog.ui.viewmodel.ReaderUiState

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun AuthAccountScreen(
    uiState: ReaderUiState,
    viewModel: MainViewModel,
    onAuthCompleted: () -> Unit,
    onBack: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val profile = uiState.profile

    LaunchedEffect(profile?.id) {
        if (profile != null) {
            viewModel.refreshSecurityPanels()
        }
    }

    val avatarPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.GetContent(),
    ) { uri: Uri? ->
        if (uri != null) {
            viewModel.uploadAvatarFromUri(context, uri)
        }
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background,
                    titleContentColor = MaterialTheme.colorScheme.onBackground,
                ),
                title = { Text(if (profile != null) "Manage Account" else "Login & Register", fontWeight = FontWeight.Bold) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            uiState.authError?.let { err ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color(0xFF450A0A)),
                    border = BorderStroke(1.dp, Color(0xFF991B1B)),
                ) {
                    Text(
                        text = err,
                        color = Color(0xFFFECACA),
                        modifier = Modifier.padding(12.dp),
                    )
                }
            }
            uiState.authInfo?.let { info ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color(0xFF052E16)),
                    border = BorderStroke(1.dp, Color(0xFF166534)),
                ) {
                    Text(
                        text = info,
                        color = Color(0xFFBBF7D0),
                        modifier = Modifier.padding(12.dp),
                    )
                }
            }

            if (profile != null) {
                var displayName by remember(profile.displayName) { mutableStateOf(profile.displayName) }
                var firstName by remember(profile.firstName) { mutableStateOf(profile.firstName) }
                var lastName by remember(profile.lastName) { mutableStateOf(profile.lastName) }
                var bio by remember(profile.bio) { mutableStateOf(profile.bio) }

                var currentPw by remember { mutableStateOf("") }
                var newPw by remember { mutableStateOf("") }
                var confirmPw by remember { mutableStateOf("") }
                var revokeOthersPw by remember { mutableStateOf(true) }

                var twoFactorCodeInput by remember { mutableStateOf("") }
                var showDisableTwoFactor by remember { mutableStateOf(false) }
                var disableInput by remember { mutableStateOf("") }

                // Profile header card
                Card(modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(60.dp)
                                .clip(CircleShape)
                                .background(BrandGold),
                            contentAlignment = Alignment.Center,
                        ) {
                            if (profile.photoUrl.startsWith("https://")) {
                                AsyncImage(
                                    model = profile.photoUrl,
                                    contentDescription = "Profile photo",
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.fillMaxSize(),
                                )
                            } else {
                                Icon(Icons.Default.Person, contentDescription = null, tint = BrandSlate)
                            }
                        }
                        Spacer(modifier = Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(profile.displayName, fontWeight = FontWeight.Bold)
                            Text(
                                "${profile.email}${if (profile.username.isNotBlank()) " · @${profile.username}" else ""}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                "Role: ${profile.wpRoleLabel}",
                                style = MaterialTheme.typography.labelMedium,
                                color = BrandGold,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        OutlinedButton(
                            enabled = !uiState.authBusy,
                            onClick = { avatarPicker.launch("image/*") },
                        ) {
                            Icon(Icons.Default.PhotoCamera, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("Photo")
                        }
                    }
                }

                // Edit profile
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Profile Details", fontWeight = FontWeight.Bold)
                        OutlinedTextField(
                            value = displayName,
                            onValueChange = { displayName = it },
                            label = { Text("Display Name *") },
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = firstName,
                                onValueChange = { firstName = it },
                                label = { Text("First Name") },
                                modifier = Modifier.weight(1f),
                            )
                            OutlinedTextField(
                                value = lastName,
                                onValueChange = { lastName = it },
                                label = { Text("Last Name") },
                                modifier = Modifier.weight(1f),
                            )
                        }
                        OutlinedTextField(
                            value = bio,
                            onValueChange = { bio = it },
                            label = { Text("Bio / About") },
                            minLines = 3,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Button(
                            enabled = !uiState.authBusy,
                            onClick = { viewModel.updateProfile(displayName, firstName, lastName, bio) },
                            colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text("Save Profile Changes", fontWeight = FontWeight.Bold)
                        }
                    }
                }

                // Change Password
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.LockReset, contentDescription = null, tint = BrandGold)
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                if (profile.hasLocalPassword) "Change Password" else "Set Account Password",
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        if (profile.hasLocalPassword) {
                            OutlinedTextField(
                                value = currentPw,
                                onValueChange = { currentPw = it },
                                label = { Text("Current Password") },
                                visualTransformation = PasswordVisualTransformation(),
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        OutlinedTextField(
                            value = newPw,
                            onValueChange = { newPw = it },
                            label = { Text("New Password (min 6 chars)") },
                            visualTransformation = PasswordVisualTransformation(),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = confirmPw,
                            onValueChange = { confirmPw = it },
                            label = { Text("Confirm New Password") },
                            visualTransformation = PasswordVisualTransformation(),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(checked = revokeOthersPw, onCheckedChange = { revokeOthersPw = it })
                            Text("Sign out all other logged-in devices", style = MaterialTheme.typography.bodySmall)
                        }
                        Button(
                            enabled = !uiState.authBusy && newPw.length >= 6 && newPw == confirmPw,
                            onClick = {
                                viewModel.changePassword(currentPw, newPw, revokeOthersPw)
                                currentPw = ""
                                newPw = ""
                                confirmPw = ""
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(if (profile.hasLocalPassword) "Update Password" else "Set Password", fontWeight = FontWeight.Bold)
                        }
                    }
                }

                // Two-Factor Authentication (Optional: Email Code OR Authenticator App)
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.VerifiedUser, contentDescription = null, tint = BrandGold)
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                "Two-Factor Authentication (Optional)",
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.weight(1f),
                            )
                            Surface(
                                color = if (uiState.twoFactorStatus.enabled) Color(0xFFDCFCE7) else Color(0xFFE2E8F0),
                                shape = RoundedCornerShape(10.dp),
                            ) {
                                Text(
                                    text = if (uiState.twoFactorStatus.enabled) {
                                        if (uiState.twoFactorStatus.method == "email") "ON · Email" else "ON · App"
                                    } else {
                                        "OFF"
                                    },
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = BrandSlate,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                )
                            }
                        }

                        Text(
                            "Choose Email Verification Code or Authenticator App. Applies only to Email & Password logins (website and app). Google Sign-In skips 2FA automatically.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )

                        val setup = uiState.twoFactorSetup
                        if (!uiState.twoFactorStatus.enabled && setup == null) {
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(
                                    enabled = !uiState.authBusy,
                                    onClick = {
                                        twoFactorCodeInput = ""
                                        viewModel.startTwoFactorSetup("totp")
                                    },
                                ) {
                                    Icon(Icons.Default.QrCode2, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("Use Authenticator App")
                                }
                                OutlinedButton(
                                    enabled = !uiState.authBusy,
                                    onClick = {
                                        twoFactorCodeInput = ""
                                        viewModel.startTwoFactorSetup("email")
                                    },
                                ) {
                                    Icon(Icons.Default.MarkEmailRead, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("Use Email Code")
                                }
                            }
                        }

                        if (setup != null) {
                            if (setup.method == "email") {
                                Text(
                                    "Enter the 6-digit verification code sent to ${setup.emailMasked ?: profile.email}:",
                                    fontWeight = FontWeight.SemiBold,
                                    style = MaterialTheme.typography.bodySmall,
                                )
                                OutlinedButton(
                                    enabled = !uiState.authBusy,
                                    onClick = { viewModel.sendTwoFactorActionCode("setup") },
                                ) {
                                    Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("Resend Email Code")
                                }
                            } else {
                                Text(
                                    "Add this secret key in Google Authenticator / Authy, then enter the 6-digit code:",
                                    fontWeight = FontWeight.SemiBold,
                                    style = MaterialTheme.typography.bodySmall,
                                )
                                Text(
                                    text = setup.secret,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                )
                                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(onClick = {
                                        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                        cm.setPrimaryClip(ClipData.newPlainText("2FA Key", setup.secret))
                                        Toast.makeText(context, "Setup key copied", Toast.LENGTH_SHORT).show()
                                    }) {
                                        Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(modifier = Modifier.width(4.dp))
                                        Text("Copy Key")
                                    }
                                    if (setup.otpauthUrl.isNotBlank()) {
                                        OutlinedButton(onClick = {
                                            runCatching {
                                                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(setup.otpauthUrl)))
                                            }
                                        }) {
                                            Icon(Icons.Default.OpenInNew, contentDescription = null, modifier = Modifier.size(16.dp))
                                            Spacer(modifier = Modifier.width(4.dp))
                                            Text("Open Authenticator")
                                        }
                                    }
                                }
                            }
                            OutlinedTextField(
                                value = twoFactorCodeInput,
                                onValueChange = { if (it.length <= 6) twoFactorCodeInput = it },
                                label = {
                                    Text(if (setup.method == "email") "6-digit email code" else "6-digit authenticator code")
                                },
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                                TextButton(onClick = { viewModel.cancelTwoFactorSetup() }) { Text("Cancel") }
                                Button(
                                    enabled = !uiState.authBusy && twoFactorCodeInput.trim().length == 6,
                                    onClick = { viewModel.confirmEnableTwoFactor(twoFactorCodeInput) },
                                    colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                                ) {
                                    Text("Verify & Turn On")
                                }
                            }
                        }

                        if (uiState.twoFactorStatus.enabled && setup == null && !showDisableTwoFactor) {
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(
                                    enabled = !uiState.authBusy,
                                    onClick = {
                                        val nextMethod = if (uiState.twoFactorStatus.method == "email") "totp" else "email"
                                        twoFactorCodeInput = ""
                                        viewModel.startTwoFactorSetup(nextMethod)
                                    },
                                ) {
                                    Text(
                                        if (uiState.twoFactorStatus.method == "email") {
                                            "Switch to Authenticator App"
                                        } else {
                                            "Switch to Email Code"
                                        },
                                    )
                                }
                                OutlinedButton(onClick = { showDisableTwoFactor = true }) {
                                    Text("Turn Off 2FA")
                                }
                            }
                        }

                        if (uiState.twoFactorStatus.enabled && showDisableTwoFactor) {
                            if (uiState.twoFactorStatus.method == "email") {
                                OutlinedButton(
                                    enabled = !uiState.authBusy,
                                    onClick = { viewModel.sendTwoFactorActionCode("disable") },
                                ) {
                                    Text("Send Code to ${uiState.twoFactorStatus.emailMasked ?: "Email"}")
                                }
                            }
                            OutlinedTextField(
                                value = disableInput,
                                onValueChange = { disableInput = it },
                                label = { Text("Enter 6-digit code or current password") },
                                visualTransformation = PasswordVisualTransformation(),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                                TextButton(onClick = { showDisableTwoFactor = false }) { Text("Cancel") }
                                Button(
                                    enabled = !uiState.authBusy && disableInput.isNotBlank(),
                                    onClick = {
                                        viewModel.disableTwoFactor(disableInput)
                                        disableInput = ""
                                        showDisableTwoFactor = false
                                    },
                                ) { Text("Confirm Turn Off") }
                            }
                        }
                    }
                }

                // Logged-In Devices (Website + App synced)
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.Devices, contentDescription = null, tint = BrandGold)
                            Spacer(modifier = Modifier.width(8.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                val count = uiState.devices.size.coerceAtLeast(1)
                                Text("Logged-In Devices ($count)", fontWeight = FontWeight.Bold)
                                Text(
                                    "Signed in on $count ${if (count == 1) "device" else "devices"} across website & app",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            IconButton(onClick = { viewModel.refreshSecurityPanels() }) {
                                Icon(Icons.Default.Refresh, contentDescription = "Refresh")
                            }
                        }
                        if (uiState.devices.size > 1) {
                            TextButton(
                                onClick = { viewModel.revokeOtherSessions() },
                                modifier = Modifier.align(Alignment.End),
                            ) {
                                Text("Sign Out Others")
                            }
                        }
                        uiState.devices.forEach { d ->
                            HorizontalDivider()
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 4.dp)) {
                                Icon(
                                    if (d.source == "web" || d.platform == "web") Icons.Default.Language else Icons.Default.Smartphone,
                                    contentDescription = null,
                                )
                                Spacer(modifier = Modifier.width(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Text(d.deviceName, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyMedium)
                                        Surface(
                                            color = if (d.source == "web") Color(0xFFDBEAFE) else Color(0xFFCCFBF1),
                                            shape = RoundedCornerShape(8.dp),
                                        ) {
                                            Text(
                                                if (d.source == "web") "Website" else "App",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = BrandSlate,
                                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                            )
                                        }
                                        if (d.isCurrent) {
                                            Surface(
                                                color = BrandGold.copy(alpha = 0.25f),
                                                shape = RoundedCornerShape(8.dp),
                                            ) {
                                                Text(
                                                    "This device",
                                                    style = MaterialTheme.typography.labelSmall,
                                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                                )
                                            }
                                        }
                                    }
                                    Text(
                                        "${if (d.authMethod == "google") "Google Sign-In" else "Email & Password"} · IP ${d.ipMasked} · ${d.lastActiveAt.substringBefore("T")}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                TextButton(onClick = {
                                    if (d.isCurrent) viewModel.signOut(false) else viewModel.revokeSession(d.sid)
                                }) {
                                    Text("Sign Out")
                                }
                            }
                        }
                    }
                }

                // Recent Login History
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.History, contentDescription = null, tint = BrandGold)
                            Spacer(modifier = Modifier.width(8.dp))
                            Text("Recent Login History", fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                        }
                        if (uiState.loginHistory.isEmpty()) {
                            Text(
                                "No recent sign-in activity recorded yet.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        } else {
                            uiState.loginHistory.take(15).forEach { entry ->
                                HorizontalDivider()
                                Column(modifier = Modifier.padding(vertical = 4.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Text(entry.device, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodySmall)
                                        Surface(
                                            color = if (entry.source == "web") Color(0xFFDBEAFE) else Color(0xFFCCFBF1),
                                            shape = RoundedCornerShape(8.dp),
                                        ) {
                                            Text(
                                                if (entry.source == "web") "Website" else "App",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = BrandSlate,
                                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                            )
                                        }
                                        if (entry.newDevice) {
                                            Surface(color = Color(0xFFFEF3C7), shape = RoundedCornerShape(8.dp)) {
                                                Text(
                                                    "New device",
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = BrandSlate,
                                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                                )
                                            }
                                        }
                                    }
                                    Text(
                                        "${entry.timeLabel} · ${if (entry.authMethod == "google") "Google Sign-In" else "Email & Password"} · IP ${entry.ipMasked}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(
                        onClick = { viewModel.signOut(false) },
                        modifier = Modifier.weight(1f),
                    ) { Text("Sign Out Device") }
                    OutlinedButton(
                        onClick = { viewModel.signOut(true) },
                        modifier = Modifier.weight(1f),
                    ) { Text("Sign Out All", color = Color(0xFFB91C1C)) }
                }
            } else if (uiState.twoFactorChallenge != null) {
                val challenge = uiState.twoFactorChallenge
                var code by remember { mutableStateOf("") }

                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
                    border = BorderStroke(1.dp, BrandGold.copy(alpha = 0.45f)),
                ) {
                    Text(
                        text = if (challenge.method == "email") {
                            "Two-Factor Verification required for ${challenge.emailMasked ?: challenge.email}. Enter the 6-digit code sent to your email."
                        } else {
                            "Two-Factor Verification required for ${challenge.email}. Enter the 6-digit code from your authenticator app."
                        },
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                        modifier = Modifier.padding(14.dp),
                    )
                }
                OutlinedTextField(
                    value = code,
                    onValueChange = { if (it.length <= 6) code = it },
                    label = {
                        Text(if (challenge.method == "email") "6-digit Email Verification Code" else "6-digit Verification Code")
                    },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth(),
                )
                if (challenge.method == "email") {
                    TextButton(
                        enabled = !uiState.authBusy,
                        onClick = { viewModel.resendLoginTwoFactorCode() },
                        modifier = Modifier.align(Alignment.End),
                    ) {
                        Text("Resend Email Code")
                    }
                }
                Button(
                    enabled = !uiState.authBusy && code.trim().length == 6,
                    onClick = { viewModel.verifyTwoFactorLogin(code, onAuthCompleted) },
                    colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Verify & Login", fontWeight = FontWeight.Bold)
                }
                TextButton(onClick = { viewModel.cancelTwoFactorChallenge() }) {
                    Text("Back to Login")
                }
            } else {
                // Login / Register / Forgot (only Login and Register tabs; Forgot password uses Email only)
                var mode by remember { mutableIntStateOf(0) } // 0 = Login, 1 = Register, 2 = Forgot
                var username by remember { mutableStateOf("") }
                var email by remember { mutableStateOf("") }
                var password by remember { mutableStateOf("") }
                var showPw by remember { mutableStateOf(false) }

                SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                    SegmentedButton(
                        selected = mode != 1,
                        onClick = {
                            mode = 0
                            viewModel.clearAuthMessages()
                        },
                        shape = SegmentedButtonDefaults.itemShape(0, 2),
                        label = { Text("Login") },
                    )
                    SegmentedButton(
                        selected = mode == 1,
                        onClick = {
                            mode = 1
                            viewModel.clearAuthMessages()
                        },
                        shape = SegmentedButtonDefaults.itemShape(1, 2),
                        label = { Text("Register") },
                    )
                }

                if (mode == 1) {
                    OutlinedTextField(
                        value = username,
                        onValueChange = { username = it },
                        label = { Text("Username") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }

                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it },
                    label = { Text("Email Address") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )

                if (mode != 2) {
                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it },
                        label = { Text("Password") },
                        singleLine = true,
                        visualTransformation = if (showPw) VisualTransformation.None else PasswordVisualTransformation(),
                        trailingIcon = {
                            IconButton(onClick = { showPw = !showPw }) {
                                Icon(if (showPw) Icons.Default.VisibilityOff else Icons.Default.Visibility, contentDescription = null)
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }

                if (mode == 0) {
                    TextButton(
                        onClick = {
                            mode = 2
                            viewModel.clearAuthMessages()
                        },
                        modifier = Modifier.align(Alignment.End),
                    ) {
                        Text("Forgot password?")
                    }
                }

                Button(
                    enabled = !uiState.authBusy,
                    onClick = {
                        when (mode) {
                            1 -> viewModel.registerSubscriber(username, email, password, onAuthCompleted)
                            2 -> viewModel.forgotPassword(email)
                            else -> viewModel.loginWithEmail(email, password, onAuthCompleted)
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    if (uiState.authBusy) {
                        CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = BrandSlate)
                    } else {
                        Text(
                            when (mode) {
                                1 -> "Create Account"
                                2 -> "Send Reset Link"
                                else -> "Login"
                            },
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }

                if (mode == 2) {
                    TextButton(
                        onClick = { mode = 0 },
                        modifier = Modifier.align(Alignment.CenterHorizontally),
                    ) { Text("Back to Login") }
                }

                HorizontalDivider()

                OutlinedButton(
                    enabled = !uiState.authBusy,
                    onClick = {
                        scope.launch {
                            try {
                                val credManager = CredentialManager.create(context)
                                val googleIdOption = GetGoogleIdOption.Builder()
                                    .setFilterByAuthorizedAccounts(false)
                                    .setServerClientId(viewModel.firebase.webClientId)
                                    .build()
                                val req = GetCredentialRequest.Builder()
                                    .addCredentialOption(googleIdOption)
                                    .build()
                                val result = credManager.getCredential(context, req)
                                val googleCred = GoogleIdTokenCredential.createFrom(result.credential.data)
                                viewModel.completeGoogleSignIn(googleCred.idToken, onAuthCompleted)
                            } catch (e: Exception) {
                                Toast.makeText(
                                    context,
                                    e.message ?: "Google Sign-In cancelled or unavailable.",
                                    Toast.LENGTH_LONG,
                                ).show()
                            }
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Continue with Google", fontWeight = FontWeight.Bold)
                }

                Text(
                    "Google sign-in logs into your matching account or creates a Subscriber account without 2FA prompts.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}
