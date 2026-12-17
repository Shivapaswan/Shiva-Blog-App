package np.com.shivapaswan.blog.cms.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Devices
import androidx.compose.material.icons.filled.Language
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Smartphone
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import np.com.shivapaswan.blog.cms.model.CmsRole
import np.com.shivapaswan.blog.cms.model.CwmUserRecord
import np.com.shivapaswan.blog.cms.network.CmsRepository
import np.com.shivapaswan.blog.ui.theme.BrandGold
import np.com.shivapaswan.blog.ui.theme.BrandSlate

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CwmUsersTab(
    cmsRepo: CmsRepository,
    currentUserId: Int,
) {
    val scope = rememberCoroutineScope()
    var users by remember { mutableStateOf<List<CwmUserRecord>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var busy by remember { mutableStateOf(false) }
    var search by remember { mutableStateOf("") }
    var statusFilter by remember { mutableStateOf("all") }
    var message by remember { mutableStateOf<String?>(null) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var rolePickerUser by remember { mutableStateOf<CwmUserRecord?>(null) }
    var rejectReasonUser by remember { mutableStateOf<CwmUserRecord?>(null) }
    var rejectReasonText by remember { mutableStateOf("") }

    fun loadUsers() {
        scope.launch {
            loading = true
            errorMsg = null
            runCatching { cmsRepo.fetchCwmUsers() }
                .onSuccess { users = it }
                .onFailure { errorMsg = it.message ?: "Unable to load writers & users." }
            loading = false
        }
    }

    LaunchedEffect(Unit) { loadUsers() }

    val filtered = remember(users, search, statusFilter) {
        val q = search.trim().lowercase()
        users.filter { u ->
            val matchesQuery = q.isEmpty() ||
                u.displayName.lowercase().contains(q) ||
                u.email.lowercase().contains(q) ||
                u.username.lowercase().contains(q)
            val matchesFilter = when (statusFilter) {
                "online" -> u.isOnline
                "pending" -> u.cwmWriterStatus == "pending"
                "suspended" -> u.cwmUserStatus == "suspended"
                else -> true
            }
            matchesQuery && matchesFilter
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "Manage Writers & Users (${filtered.size})",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f),
                )
                IconButton(onClick = { loadUsers() }) {
                    Icon(Icons.Default.Refresh, contentDescription = "Refresh Users")
                }
            }

            OutlinedTextField(
                value = search,
                onValueChange = { search = it },
                placeholder = { Text("Search name, email, or username...") },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )

            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf("all" to "All", "online" to "Online", "pending" to "Pending", "suspended" to "Suspended").forEach { (k, label) ->
                    val selected = statusFilter == k
                    OutlinedButton(
                        onClick = { statusFilter = k },
                        colors = if (selected) {
                            ButtonDefaults.outlinedButtonColors(containerColor = BrandGold.copy(alpha = 0.2f))
                        } else {
                            ButtonDefaults.outlinedButtonColors()
                        },
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                    ) {
                        Text(label, style = MaterialTheme.typography.labelMedium)
                    }
                }
            }

            message?.let { Text(it, color = Color(0xFF4ADE80), style = MaterialTheme.typography.bodySmall) }
            errorMsg?.let { Text(it, color = Color(0xFFFCA5A5), style = MaterialTheme.typography.bodySmall) }
        }

        if (loading && users.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = BrandGold)
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(filtered, key = { it.id }) { user ->
                    val isSelf = user.id == currentUserId
                    Card(
                        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Box(
                                    modifier = Modifier
                                        .size(10.dp)
                                        .clip(CircleShape)
                                        .background(if (user.isOnline) Color(0xFF16A34A) else Color(0xFF94A3B8)),
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = user.displayName.ifBlank { user.username },
                                        fontWeight = FontWeight.Bold,
                                    )
                                    Text(
                                        text = "${user.email} · @${user.username}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                Surface(
                                    color = if (user.isOnline) Color(0xFFDCFCE7) else Color(0xFFE2E8F0),
                                    shape = RoundedCornerShape(10.dp),
                                ) {
                                    Text(
                                        text = if (user.isOnline) "Online" else "Offline",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = BrandSlate,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                    )
                                }
                            }

                            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Surface(color = BrandGold.copy(alpha = 0.2f), shape = RoundedCornerShape(8.dp)) {
                                    Text(
                                        user.wpRoleLabel,
                                        style = MaterialTheme.typography.labelSmall,
                                        fontWeight = FontWeight.SemiBold,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                    )
                                }
                                Surface(color = Color(0xFFF1F5F9), shape = RoundedCornerShape(8.dp)) {
                                    Text(
                                        "Writer: ${user.cwmWriterStatus}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = BrandSlate,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                    )
                                }
                                Surface(color = Color(0xFFF1F5F9), shape = RoundedCornerShape(8.dp)) {
                                    Text(
                                        "Posts: ${user.postCount}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = BrandSlate,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                    )
                                }
                            }

                            Text(
                                text = "Last login: ${user.lastLoginAt ?: "No recorded session"} · Active sessions: ${user.activeSessionsCount}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )

                            if (user.activeSessions.isNotEmpty()) {
                                HorizontalDivider()
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(Icons.Default.Devices, contentDescription = null, modifier = Modifier.size(16.dp), tint = BrandGold)
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("Active Sessions", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                                }
                                user.activeSessions.forEach { sess ->
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        modifier = Modifier.fillMaxWidth(),
                                    ) {
                                        Icon(
                                            if (sess.source == "web") Icons.Default.Language else Icons.Default.Smartphone,
                                            contentDescription = null,
                                            modifier = Modifier.size(16.dp),
                                        )
                                        Spacer(modifier = Modifier.width(6.dp))
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                "${sess.deviceName} (${if (sess.source == "web") "Website" else "App"})",
                                                style = MaterialTheme.typography.labelSmall,
                                                fontWeight = FontWeight.SemiBold,
                                            )
                                            Text(
                                                "IP ${sess.ipMasked} · ${sess.lastActiveAt.substringBefore("T")}",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                        if (!isSelf) {
                                            IconButton(
                                                enabled = !busy,
                                                onClick = {
                                                    scope.launch {
                                                        busy = true
                                                        runCatching {
                                                            cmsRepo.performCwmUserAction(user.id, "revoke_session", sid = sess.sid)
                                                        }.onSuccess {
                                                            message = "Session signed out for ${user.displayName}."
                                                            loadUsers()
                                                        }.onFailure { errorMsg = it.message }
                                                        busy = false
                                                    }
                                                },
                                            ) {
                                                Icon(Icons.Default.Logout, contentDescription = "Force Logout Session", modifier = Modifier.size(18.dp))
                                            }
                                        }
                                    }
                                }
                            }

                            if (!isSelf) {
                                HorizontalDivider()
                                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    if (user.cwmWriterStatus == "pending") {
                                        Button(
                                            enabled = !busy,
                                            onClick = {
                                                scope.launch {
                                                    busy = true
                                                    runCatching { cmsRepo.performCwmUserAction(user.id, "approve") }
                                                        .onSuccess {
                                                            message = "Approved ${user.displayName}."
                                                            loadUsers()
                                                        }
                                                        .onFailure { errorMsg = it.message }
                                                    busy = false
                                                }
                                            },
                                            colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                                        ) { Text("Approve") }
                                        OutlinedButton(
                                            enabled = !busy,
                                            onClick = {
                                                rejectReasonUser = user
                                                rejectReasonText = ""
                                            },
                                        ) { Text("Reject") }
                                    }

                                    Box {
                                        OutlinedButton(enabled = !busy, onClick = { rolePickerUser = user }) {
                                            Text("Change Role")
                                        }
                                        DropdownMenu(
                                            expanded = rolePickerUser?.id == user.id,
                                            onDismissRequest = { rolePickerUser = null },
                                        ) {
                                            listOf(
                                                CmsRole.CONTENT_WRITER,
                                                CmsRole.AUTHOR,
                                                CmsRole.EDITOR,
                                                CmsRole.CONTENT_WRITER_MANAGER,
                                                CmsRole.SUBSCRIBER,
                                            ).forEach { r ->
                                                DropdownMenuItem(
                                                    text = { Text(r.label) },
                                                    onClick = {
                                                        rolePickerUser = null
                                                        scope.launch {
                                                            busy = true
                                                            runCatching {
                                                                cmsRepo.performCwmUserAction(user.id, "change_role", targetRole = r.wire)
                                                            }.onSuccess {
                                                                message = "Updated role for ${user.displayName} to ${r.label}."
                                                                loadUsers()
                                                            }.onFailure { errorMsg = it.message }
                                                            busy = false
                                                        }
                                                    },
                                                )
                                            }
                                        }
                                    }

                                    val isSusp = user.cwmUserStatus == "suspended"
                                    OutlinedButton(
                                        enabled = !busy,
                                        onClick = {
                                            scope.launch {
                                                busy = true
                                                runCatching {
                                                    cmsRepo.performCwmUserAction(user.id, if (isSusp) "unsuspend" else "suspend")
                                                }.onSuccess {
                                                    message = if (isSusp) "Reinstated ${user.displayName}." else "Suspended ${user.displayName}."
                                                    loadUsers()
                                                }.onFailure { errorMsg = it.message }
                                                busy = false
                                            }
                                        },
                                    ) {
                                        Text(if (isSusp) "Unsuspend" else "Suspend")
                                    }

                                    if (user.activeSessionsCount > 0) {
                                        OutlinedButton(
                                            enabled = !busy,
                                            onClick = {
                                                scope.launch {
                                                    busy = true
                                                    runCatching { cmsRepo.performCwmUserAction(user.id, "force_logout_all") }
                                                        .onSuccess {
                                                            message = "Signed out all devices for ${user.displayName}."
                                                            loadUsers()
                                                        }
                                                        .onFailure { errorMsg = it.message }
                                                    busy = false
                                                }
                                            },
                                        ) {
                                            Text("Logout All", color = Color(0xFFB91C1C))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    rejectReasonUser?.let { target ->
        AlertDialog(
            onDismissRequest = { rejectReasonUser = null },
            title = { Text("Reject Writer Application") },
            text = {
                OutlinedTextField(
                    value = rejectReasonText,
                    onValueChange = { rejectReasonText = it },
                    label = { Text("Feedback for applicant") },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        val reason = rejectReasonText.trim()
                        rejectReasonUser = null
                        scope.launch {
                            busy = true
                            runCatching { cmsRepo.performCwmUserAction(target.id, "reject", reason = reason) }
                                .onSuccess {
                                    message = "Application rejected."
                                    loadUsers()
                                }
                                .onFailure { errorMsg = it.message }
                            busy = false
                        }
                    },
                ) { Text("Confirm Reject") }
            },
            dismissButton = {
                TextButton(onClick = { rejectReasonUser = null }) { Text("Cancel") }
            },
        )
    }
}
